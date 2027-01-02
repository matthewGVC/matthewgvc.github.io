/* ============================================================
   The Sunday email's builder (helper/weekly-report.js, overhaul step 3).
     node scripts/test-weekly-report.js
   ============================================================ */
require('./pretend-clock.js').pin('2026-12-15T17:00:00Z');   // the words below hold fixed dates, so the day is fixed too
const R = require('../helper/weekly-report.js');
let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  if (!ok) console.log('  FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got));
}
const prop = (o) => Object.assign({ id: 'p1', slug: '1-test-st', label: '1 Test St', kind: 'sale', market: 'NJ', stage: 'In contract', core: { address: '1 Test St' },
  milestones: { contractOn: { on: '2026-10-01' }, closedOn: { on: '2026-11-04' } }, match: { list: [] }, version: 1 }, o);
const empty = R.build({}, { today: '2026-11-08' });
check('empty: a subject and zero counts', [empty.subject, empty.counts], ['GVC week to Nov 8', { live: 0, contract: 0, closed: 0, upcoming: 0, agenda: 0, errors: 0 }]);
const one = R.build({ properties: [prop()] }, { today: '2026-11-02' });
check('a closing this week is under Deal dates, once, not on the agenda', [one.counts.contract, one.counts.upcoming, /Deal dates[\s\S]*Nov&nbsp;4[\s\S]*1 Test St[\s\S]*Closed \(date ahead\)/.test(one.html), one.html.split('>1 Test St<').length - 1], [1, 1, true, 1]);
check('the head figure for the listings on the market reads Active, never Live', [/>Active</.test(one.html), />Live</.test(one.html)], [true, false]);
const ccWeek = R.build({ properties: [prop({ id: 'p9', slug: '2-test-st', label: '2 Test St', core: { address: '2 Test St' }, milestones: { ccOn: { on: '2026-11-05' } } })] }, { today: '2026-11-02' });
check('a planned CC Date this week is listed under Deal dates as Contract closing', /Deal dates[\s\S]*Nov&nbsp;5[\s\S]*2 Test St[\s\S]*Contract closing/.test(ccWeek.html), true);
/* stage 4: a deal that moved to Sold this week is in the closings and the change lines, not in the live sections */
const sold = R.build({ properties: [prop({ stage: 'Sold', milestones: { closedOn: { on: '2026-11-05' } } })],
  changes: [{ property_id: 'p1', field: 'stage', old_value: 'In contract', new_value: 'Sold', at: '2026-11-05T15:00:00Z', source: 'Asana' }] }, { today: '2026-11-08' });
check('a deal moved to Sold this week: closed counted, not live, not in contract, not in the deal dates', [sold.counts.closed, sold.counts.live, sold.counts.contract, sold.counts.upcoming], [1, 0, 0, 0]);
check('a deal moved to Sold this week: its change line is in What changed', /What changed this week[\s\S]*1 Test St[\s\S]*Moved to Sold/.test(sold.html), true);
/* stage 4: an imported past deal is in no section: its `history` change row (the import) and the first sync and Elliman read after it leave no line */
const past = prop({ id: 'h1', slug: '9-old-st', label: '9 Old St', stage: 'Sold', core: { address: '9 Old St', history: true }, milestones: { closedOn: { on: '2023-04-01' } }, created_at: '2023-04-01T12:00:00Z' });
const pastRows = { properties: [past], changes: [
  { property_id: 'h1', field: 'history', new_value: true, note: 'From Asana\'s past listings', source: 'Helper', at: '2026-11-05T15:00:00Z' },
  { property_id: 'h1', field: 'label', old_value: null, new_value: '9 Old St', source: 'Asana', at: '2026-11-06T15:00:00Z' },
  { property_id: 'h1', field: 'closePrice', old_value: null, new_value: 1500000, source: 'DE', at: '2026-11-06T16:00:00Z' }] };
const pastReport = R.build(pastRows, { today: '2026-11-08' });
check('a past deal imported this week: not in the counts, the closings or What changed', [pastReport.counts.closed, pastReport.counts.live, /9 Old St/.test(pastReport.html), /past listings/.test(pastReport.html)], [0, 0, false, false]);
const errs = R.build({ properties: [prop({ match: { list: [{ code: 'M3', key: 'M3', text: 'x', since: '2026-10-01' }, { code: 'M4', key: 'M4', text: 'y' }] } })] }, { today: '2026-11-02' });
check('one error count: the head figure and the agenda line agree', [errs.counts.errors, /1 of the 2 on the Errors page/.test(errs.html)], [2, true]);
const m34 = R.build({ properties: [prop({ match: { list: [{ code: 'M34', key: 'M34', text: 'x', since: '2026-10-30' }] } })] }, { today: '2026-11-02' });
check('an M34 line is on the agenda, by its short name', [m34.counts.agenda, /Contract closing passed/.test(m34.html)], [1, true]);
/* what Elliman shows, by the Errors page's own lines: on the row of a home the email names, and in a group of its own for one it only counts */
{
  const words = h => h.replace(/<(style|title)[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  const line = (code, values, o) => Object.assign({ code, key: code, text: 'x', since: '2026-10-01', values }, o), T = { today: '2026-11-02' };
  const at = (id, o) => prop(Object.assign({ id, slug: 's-' + id, label: id + ' Sample St', core: { address: id + ' Sample St' }, milestones: {}, stage: 'Live' }, o));
  const say = (ps, changes) => R.build({ properties: ps, changes }, T);
  const sold = o => at('1', Object.assign({ stage: 'In contract', milestones: { ccOn: { on: '2026-10-20' } }, match: { list: [line('M34', { ccOn: '2026-10-20' }), line('M1', { asana: 'In contract', de: 'Sold' }, { fixAt: 'Asana' })] } }, o));
  const read = [{ property_id: '1', field: 'de_stage', old_value: 'Live', new_value: 'In contract', at: '2026-10-05T14:00:00Z', source: 'DE' }, { property_id: '1', field: 'de_stage', old_value: 'In contract', new_value: 'Sold', at: '2026-10-31T02:00:00Z', source: 'DE' }];
  const a = words(say([sold()], read).html);
  check('a closing past due that Elliman shows as Sold: its row says so, with New York\'s day it was first read', /1 Sample St Was due Oct 20 Elliman shows it as Sold, first seen Oct 30/.test(a), true);
  check('and it is said once, with no group of its own', [a.split('Elliman shows it').length - 1, /Different on Elliman/.test(a)], [1, false]);
  check('with no reading of that stage to go by, no day is said, and not the line\'s own', [/shows it as Sold(?!, first seen)/.test(words(say([sold()], []).html)), /first seen/.test(words(say([sold()], read.slice(0, 1)).html))], [true, false]);
  check('dismissed on the Errors page: nothing is said', /on Elliman|Elliman shows/.test(words(say([sold({ match: { list: [line('M1', { asana: 'In contract', de: 'Sold' }, { fixAt: 'Asana' })], dismissed: { M1: { values: { asana: 'In contract', de: 'Sold' } } } } })], read).html)), false);
  const gone = say([at('2', { match: { list: [line('M44', { lastSeen: '2026-10-23' })] } }), at('3')], []), g = words(gone.html);
  check('one counted as Active that Elliman no longer shows is named, and the count is still Asana\'s', [gone.counts.live, /Different on Elliman The figures above go by the stage in Asana\. 2 Sample St Last seen on Elliman Oct 23/.test(g), /3 Sample St/.test(g)], [2, true, false]);
  check('an ended exclusive that has left Elliman says both on one row', /2 Sample St Ended Oct 20 Last seen on Elliman Oct 23/.test(words(say([at('2', { match: { list: [line('M9', { exclusiveExpiresOn: '2026-10-20', lastSeen: '2026-10-23' })] } })], []).html)), true);
  const m1 = (de, to) => line('M1', { asana: 'In contract', de }, { fixAt: to || 'Asana' });
  check('a home in two groups says it once', (() => { const w = words(say([at('5', { stage: 'In contract', match: { list: [line('M21', { stage: 'In contract' }), m1('Sold')] } })], []).html); return [w.split('5 Sample St').length - 1 > 1, w.split('Elliman shows it').length - 1]; })(), [true, 1]);
  check('ahead and then gone: one line, and it no longer "shows" anything', (w => [/Last seen on Elliman Oct 23, as Sold/.test(w), /shows it as/.test(w)])(words(say([at('6', { stage: 'In contract', milestones: { ccOn: { on: '2026-12-20' } }, match: { list: [m1('Sold'), line('M44', { lastSeen: '2026-10-23' })] } })], []).html)), [true, false]);
  const dev = { id: 'dF', slug: 'f', label: '7 Sample St', market: 'NJ', status: 'active', house_listing_id: '7', milestones: {}, facts: { homes: 1 }, overview: {} };
  check('a house drawn as its development is named too, with its own day', /Different on Elliman.*7 Sample St Elliman shows it as Active, first seen Oct 30/.test(words(R.build({ properties: [at('7', { stage: 'Prep', dev_project_id: 'dF', match: { list: [line('M1', { asana: 'Prep', de: 'Live' }, { fixAt: 'Asana' })] } })], devProjects: [dev],
    changes: [{ property_id: '7', field: 'de_stage', old_value: null, new_value: 'Live', at: '2026-10-30T14:00:00Z', source: 'DE' }] }, T).html)), true);
  // the send at 8 PM on a Sunday in New York, 1 AM on Monday in UTC: an exclusive that ended on the Friday has ended, even where the stored line is from before it did
  const ends = on => words(R.build({ properties: [at('8', { milestones: { exclusiveExpiresOn: { on, planned: true } }, match: { list: [line('M27', { exclusiveExpiresOn: on })] } })] }, { today: '2027-01-03', now: new Date('2027-01-04T01:00:00Z') }).html);
  check('the line stored before it ended: it is under Exclusive expired', (w => [/Exclusive expired 8 Sample St Ended Jan 1/.test(w), /Exclusive ending/.test(w)])(ends('2027-01-01')), [true, false]);
  check('one that ends that Sunday, or with a new date, is still ending', [/Exclusive ending 8 Sample St Ends/.test(ends('2027-01-03')), /Exclusive expired/.test(ends('2027-01-09'))], [true, false]);
  check('Elliman behind Asana, in the team\'s words', /4 Sample St Elliman still shows it as Active/.test(words(say([at('4', { stage: 'In contract', milestones: { ccOn: { on: '2026-12-20' } }, match: { list: [line('M1', { asana: 'In contract', de: 'Live' }, { fixAt: 'DE' })] } })], []).html)), true);
}
check('another market\'s edition leaves it out', R.build({ properties: [prop()] }, { today: '2026-11-02', market: 'NYC' }).counts.contract, 0);
check('no banned words', /\bDE\b|helper/.test(R.build({ properties: [prop({ match: { list: [{ code: 'M3', key: 'M3', text: 'Asana says $1; DE says $2.' }] } })] }, { today: '2026-11-02' }).html), false);
/* a new development whose every home is a listing (D169): counted once, as that listing */
{
  const d = { id: 'dB', slug: '619-bradley', label: '619 Bradley', market: 'NJ', status: 'active', house_listing_id: 'b1', milestones: {}, facts: {}, overview: {} };
  const h = (o) => prop(Object.assign({ id: 'b1', slug: '619-bradley-ave', label: '619 Bradley Ave', market: 'NJ', stage: 'Live', dev_project_id: 'dB', core: { address: '619 Bradley Ave' }, asana: { section: 'Active' } }, o));
  const listed = R.build({ properties: [h()], devProjects: [d] }, { today: '2026-11-02' }).html, folded = R.build({ properties: [h({ stage: 'Prep', asana: { section: '🏗️TJ New Dev' } })], devProjects: [d] }, { today: '2026-11-02' }).html;
  check('a listed home\'s development leaves the no-schedule line; one still to be listed is on it', [/No schedule linked yet/.test(listed), /No schedule linked yet[\s\S]*619 Bradley/.test(folded)], [false, true]);
}
const n = R.build({ properties: [prop()], changes: [{ property_id: 'p1', at: '2026-11-01T10:00:00Z', field: null, note: 'Buyer\'s lender asked for the appraisal' },
  { property_id: 'p1', at: '2026-11-01T11:00:00Z', field: 'piece:showsheet', new_value: 'x.pdf', note: 'Showsheet made' }] }, { today: '2026-11-02' });
check('notes under What changed; pieces made under Marketing', [/What changed this week[\s\S]*appraisal/.test(n.html), /Made this week[\s\S]*1 Test St/.test(n.html), /x\.pdf/.test(n.html)], [true, true, false]);

/* one street name in two towns: each says its town, and neither's news is read as the other's. One town, or New York, adds nothing */
{
  const h = (id, town, o) => prop(Object.assign({ id, slug: 's-' + id, label: '12 Sample Ct', stage: 'Live', core: { address: '12 Sample Ct', city: town }, milestones: {}, created_at: '2026-01-01T12:00:00Z' }, o));
  const ch = [{ property_id: 'a', field: 'stage', old_value: 'Live', new_value: 'In contract', at: '2026-11-01T10:00:00Z', source: 'Asana' }, { property_id: 'b', field: 'price', old_value: 900000, new_value: 850000, at: '2026-11-01T11:00:00Z', source: 'Asana' }];
  const say = l => R.build({ properties: l, changes: ch }, { today: '2026-11-02' }).html.split('What changed this week')[1] || '';
  const two = say([h('a', 'Rumson', { stage: 'In contract' }), h('b', 'Toms River')]);
  check('two towns: each home has its own line, link and town', [/s-a"[^>]*>12 Sample Ct, Rumson<[\s\S]*Moved to In contract/.test(two), /s-b"[^>]*>12 Sample Ct, Toms River<[\s\S]*850,000/.test(two)], [true, true]);
  check('Wall and Wall Township are one town, and a town nobody knows adds nothing', [say([h('a', 'Wall', { stage: 'In contract' }), h('b', 'Wall Township')]), say([h('a', 'Wall', { stage: 'In contract' }), h('b', '')])].map(x => /Sample Ct, /.test(x)), [false, false]);
  check('New York\'s town tells no homes apart', /Sample Ct, /.test(say([h('a', 'New York', { market: 'NYC', stage: 'In contract' }), h('b', 'Brooklyn', { market: 'NYC' })])), false);
  const CH = require('../helper/weekly/changed.js'), devs = CH.ownNames([{ id: 'd', type: 'development', market: 'NJ', name: '12 Sample Ct', facts: { town: 'Brielle' } }, { id: 'a', type: 'listing', market: 'NJ', name: '12 Sample Ct' }], { properties: [h('a', 'Rumson')] });
  check('a development and a listing in two towns', devs.map(j => [j.name, j.baseName]), [['12 Sample Ct, Brielle', '12 Sample Ct'], ['12 Sample Ct, Rumson', '12 Sample Ct']]);
}
/* a unit Elliman has dropped isn't counted Active; a built house that is a listing isn't under New developments as well */
{
  const fig = r => r.counts.live, d = o => Object.assign({ id: 'dB', slug: 'sample', label: 'Sample Tower', market: 'FL', status: 'active', milestones: {}, facts: {}, overview: {} }, o);
  const u = (id, list) => prop({ id, slug: 'u' + id, label: 'Sample Tower - ' + id, market: 'FL', stage: 'Live', dev_project_id: 'dB', core: { address: 'Sample Tower', unit: id }, milestones: {}, match: { list } });
  check('a unit not on Elliman is not in the Active figure', fig(R.build({ properties: [u('A', []), u('B', [{ code: 'M44', key: 'M44', text: 'x', values: { lastSeen: '2026-10-20' } }])], devProjects: [d({ facts: { kind: 'building' } })] }, { today: '2026-11-02' })), 1);
  const step = done => ({ sections: [], tasks: [{ gid: '1', name: 'Certificate of occupancy', dueOn: '2026-09-01', completed: done }] });
  const house = (stage, done) => R.build({ properties: [prop({ id: 'b1', slug: 'b1', label: '12 Sample Ct', stage, dev_project_id: 'dB', core: { address: '12 Sample Ct' }, milestones: {}, asana: { section: 'Active' } })],
    devProjects: [d({ label: '12 Sample Ct', market: 'NJ', house_listing_id: 'b1', facts: { homes: 1 }, schedule: step(done) })] }, { today: '2026-11-02' }).html;
  // P2-9: a development whose linked Asana project was deleted: its dates are old, so nothing on it is late or due
  const two = { sections: [], tasks: [{ gid: '1', name: 'Framing', dueOn: '2026-09-01', completed: false }, { gid: '2', name: 'Roof', dueOn: '2026-11-08', completed: false }] };
  const lost = why => R.build({ devProjects: [d({ schedule: two, match: { list: why ? [{ code: 'M47', key: 'M47', text: 'x', values: { lost: why } }] : [] } })] }, { today: '2026-11-02' }).html, reads = h => [/1 past target/.test(h), /1 due in the next two weeks/.test(h), /nothing due/.test(h), /its Asana project was deleted, so its dates may be old/.test(h), /0 of 2 done/.test(h)];
  check('a deleted Asana project: nothing late, nothing due, and the line says why', reads(lost('deleted')), [false, false, false, true, true]);
  check('with its project there, or only closed to us, late and due are said as before', [reads(lost('')), reads(lost('moved'))], [[true, true, false, false, true], [true, true, false, false, true]]);
  check('the heading reads month first', />?The week to November&nbsp;2|The week to November 2/.test(house('Live', true)), true);
  check('a finished house on the market leaves New developments; one with a step open stays', [/1 of 1 done/.test(house('Live', true)), /0 of 1 done/.test(house('Live', false))], [false, true]);
  check('one with a step open is a listing in the totals, not a development in work too', [/0 of 1 done, counted in the listings/.test(house('Live', false)), /0 in work/.test(house('Live', false)), /1 in work/.test(house('Live', false))], [true, true, false]);
}

{
  const CHG = require('../helper/weekly/changed.js'), L = (id, city, x) => ({ id, type: 'listing', market: 'NJ', name: '12 Sample Ct', city, ...x }), D = (facts, x) => ({ id: 'd', type: 'development', market: 'NJ', name: '12 Sample Ct', facts, ...x });
  const own = (jobs, dev) => CHG.ownNames(jobs, { properties: jobs.concat(...jobs.map(j => j.homes || [])).filter(j => j.type !== 'development').map(j => ({ id: j.id, core: { city: j.city }, dev_project_id: j.of })), devProjects: dev || [] });
  const names = (...a) => own(...a).map(j => j.name), row = [{ id: 'd', house_listing_id: 'h', facts: { town: 'Sea Bright' } }];
  check('a development and its own house share one town, whichever of them says it', [names([D({ town: 'Sea Bright' }), L('h', 'Rumson')], row), names([D({}), L('h', 'Rumson'), L('x', 'Toms River')], [{ id: 'd', house_listing_id: 'h', facts: {} }])],
    [['12 Sample Ct', '12 Sample Ct'], ['12 Sample Ct, Rumson', '12 Sample Ct, Rumson', '12 Sample Ct, Toms River']]);
  check('beside another town, one town spelled two ways is written one way', [names([L('a', 'Wall Township'), L('b', 'Wall'), L('c', 'Toms River')]), names([L('a', 'RUMSON, NJ'), L('b', 'RUMSON'), L('e', 'Rumson'), L('c', 'Toms River')])],
    [['12 Sample Ct, Wall', '12 Sample Ct, Wall', '12 Sample Ct, Toms River'], ['12 Sample Ct, Rumson', '12 Sample Ct, Rumson', '12 Sample Ct, Rumson', '12 Sample Ct, Toms River']]);
  check('a home tied to its development by the link alone shares its town too', [names([D({ town: 'Sea Bright' }), L('h', 'Rumson', { of: 'd' })]), names([D({}), L('h', 'Rumson', { of: 'd' }), L('x', 'Toms River')]), own([D({}, { homes: [L('k', 'Rumson', { of: 'd' })] }), L('x', 'Toms River')]).map(j => [j.name].concat((j.homes || []).map(h => h.name)))],
    [['12 Sample Ct', '12 Sample Ct'], ['12 Sample Ct, Rumson', '12 Sample Ct, Rumson', '12 Sample Ct, Toms River'], [['12 Sample Ct, Rumson', '12 Sample Ct, Rumson'], ['12 Sample Ct, Toms River']]]);
  check('a state is no town, and a town typed small is written as the others have it', [names([L('a', 'Rumson'), L('b', 'NJ'), L('c', 'Toms River')]), names([L('a', 'wall'), L('b', 'Wall Township'), L('c', 'Toms River')])],
    [['12 Sample Ct, Rumson', '12 Sample Ct', '12 Sample Ct, Toms River'], ['12 Sample Ct, Wall Township', '12 Sample Ct, Wall Township', '12 Sample Ct, Toms River']]);
  check('a state, a zip or a lone mark is never a town, however it is written', [', NJ', 'NJ,', '.', 'N.J.', 'n. j.', 'New Jersey', 'NJ 07760', '07760', ' '].map(t => names([L('a', t), L('b', 'Rumson'), L('c', 'Brielle')]).join(' / ')), Array(9).fill('12 Sample Ct / 12 Sample Ct, Rumson / 12 Sample Ct, Brielle'));
  check('...nor makes two towns of one, and it is taken off the town', [names([L('a', 'N.J.'), L('b', 'Rumson')]), names([L('a', 'Rumson, N.J.'), L('b', 'Rumson')]), names([L('a', 'RUMSON, NJ 07760'), L('b', 'Brielle')]), names([L('a', 'Florham Park'), L('b', 'Ho-Ho-Kus, NJ')])],
    [['12 Sample Ct', '12 Sample Ct'], ['12 Sample Ct', '12 Sample Ct'], ['12 Sample Ct, Rumson', '12 Sample Ct, Brielle'], ['12 Sample Ct, Florham Park', '12 Sample Ct, Ho-Ho-Kus']]);
  check('a town whose own name holds a state keeps it, and nothing stray is left', ['West New York', 'West New York, NJ', 'Florida City', 'North New York', 'Rumson (NJ)', 'Delray Beach, Florida, USA', 'Rumson NJ 07760.', 'Rumson New Jersey', 'AVON-BY-THE-SEA', 'fair haven', 'St. Augustine', 'Ho-Ho-Kus', 'Lake Worth Beach', 'Nyack'].map(t => names([L('a', t), L('b', 'Brielle')])[0].slice(14)),
    ['West New York', 'West New York', 'Florida City', 'North New York', 'Rumson', 'Delray Beach', 'Rumson', 'Rumson', 'Avon-by-the-Sea', 'Fair Haven', 'St. Augustine', 'Ho-Ho-Kus', 'Lake Worth Beach', 'Nyack']);
  check('the spelling a person took care with beats capitals', names([L('a', 'AVON-BY-THE-SEA'), L('b', 'Avon-by-the-Sea'), L('c', 'Rumson')])[0], '12 Sample Ct, Avon-by-the-Sea');
  // what follows an address in a task's name is saved as its city when Asana's own field is empty: it can be a person
  const H = '\ud83d\udccd City/Hood', T = (id, stage, name, city, hood, m30) => prop({ id, slug: id, label: name, stage, market: 'NJ', asana_gid: 'g' + id, core: { address: '12 Sample Ct', city }, milestones: {}, asana: { name, fields: hood ? { [H]: hood } : {} }, match: { list: m30 ? [{ code: 'M30' }] : [] } });
  const WS = require('../assets/js/workspace-data.js'), all = ps => { const rows = { properties: ps, pitches: [], devProjects: [] }; return CHG.ownNames(CHG.cleanNames(WS.buildJobs(rows), rows), rows).map(j => j.name).sort(); };
  check('a surname after the address never comes back as a town', [['Pitch', false], ['Live', true], ['Live', false]].map(x => all([T('a', x[0], '12 Sample Ct - Smith', 'Smith', '', x[1]), T('b', 'Live', '12 Sample Ct', 'Rumson', 'Rumson')]).join(' / ').replace('12 Sample Ct - Smith', '12 Sample Ct')), Array(3).fill('12 Sample Ct / 12 Sample Ct'));
  check('...beside two towns too', all([T('a', 'Pitch', '12 Sample Ct - Smith', 'Smith', ''), T('b', 'Live', '12 Sample Ct', 'Rumson', 'Rumson'), T('c', 'Live', '12 Sample Ct', 'Brielle', 'Brielle')]), ['12 Sample Ct', '12 Sample Ct, Brielle', '12 Sample Ct, Rumson']);
  check('...nor because a town we hold has that word in it', all([T('a', 'Live', '12 Sample Ct - West', 'West', '', true), T('b', 'Live', '12 Sample Ct', 'Rumson', 'Rumson'), T('c', 'Live', '9 Other Rd', 'West New York', 'West New York')]), ['12 Sample Ct', '12 Sample Ct', '9 Other Rd']);
  check('a town typed there that another home has is a town', all([T('a', 'Live', '12 Sample Ct', 'Brielle', ''), T('b', 'Live', '12 Sample Ct', 'Rumson', 'Rumson'), T('c', 'Live', '9 Other Rd', 'Brielle', 'Brielle')]), ['12 Sample Ct, Brielle', '12 Sample Ct, Rumson', '9 Other Rd']);
  check('a home goes by its own development, whichever house another one points at', names([D({ town: 'Deal' }), L('h', null, { of: 'e' }), D({ town: 'Brielle' }, { id: 'e', name: '5 Other Rd' })], [{ id: 'd', house_listing_id: 'h', facts: { town: 'Deal' } }, { id: 'e', facts: { town: 'Brielle' } }]), ['12 Sample Ct, Deal', '12 Sample Ct, Brielle', '5 Other Rd']);
  const two = own([D({ town: 'Rumson' }, { homes: [L('k', null)] }), L('c', 'Toms River')]);
  check('a home listed under its development says the town too, and the row it came from is left as it was', [two[0].name, two[0].homes[0].name, two[1].name], ['12 Sample Ct, Rumson', '12 Sample Ct, Rumson', '12 Sample Ct, Toms River']);
}
check('a listing new this week says Active, never Live', /New on the board, (Active|Live)/.exec(R.build({ properties: [prop({ stage: 'Live', milestones: {}, created_at: '2026-11-01T12:00:00Z' })] }, { today: '2026-11-02' }).html)[1], 'Active');

/* Marketing's Out of date line names the piece (it printed "[object Object]"), and the listing the sync is tested on is nowhere */
{
  const T = require('../assets/js/piece-stale.js'), real = T.stale;
  T.stale = () => ({ state: 'stale', changes: [{ field: 'flipTax', label: 'Flip tax' }] });
  const html = R.build({ properties: [prop({ stage: 'Live', milestones: {} })], documents: [{ id: 'doc1', property_id: 'p1', tool: 'showsheet', built_from: { v: 2 } }] }, { today: '2026-11-02' }).html;
  T.stale = real;
  check('Out of date names the piece', [/Out of date<\/b>[\s\S]*1 Test St[\s\S]*\(showsheet\)/.test(html), /\[object/.test(html)], [true, false]);
  const test = R.build({ properties: [prop({ id: 't1', slug: '1-test-st-1a', label: '1 Test St - 1A', stage: 'Live', core: { address: '1 Test St - 1A' }, match: { list: [{ code: 'M43', key: 'M43', text: 'x' }] } })],
    changes: [{ property_id: 't1', field: 'stage', old_value: 'Prep', new_value: 'Live', at: '2026-11-01T10:00:00Z', source: 'Asana' }] }, { today: '2026-11-02' });
  check('the test listing is in no count and no line', [test.counts.live, test.counts.errors, /1 Test St - 1A/.test(test.html)], [0, 0, false]);
}

/* stage 11d: lead lines. The read day is 2026-12-13, so the week is Dec 6 to 12; a read day is only part-read and stays out */
const L = require('../assets/js/leads.js');
const dev = { id: 'd1', slug: 'casa-avenida', label: 'Casa Avenida', market: 'FL', status: 'active' };
const door = (o) => Object.assign({ id: 'w', label: 'Casa Avenida\'s website', dev_project_id: 'd1', paused: false, unnamed: false, last_lead_day: '2026-12-12', lead_days_ever: 20, usual_gap_days: 2 }, o);
const DOORS = [door({ id: 'w' }), door({ id: 'f', label: 'Casa Avenida\'s Facebook form', last_lead_day: '2026-12-02' }), door({ id: 'u', label: 'Not named yet', dev_project_id: null, unnamed: true, last_lead_day: null, lead_days_ever: 0, usual_gap_days: null })];
const DAYS = [{ door_id: 'w', day: '2026-12-06', n: 2 }, { door_id: 'w', day: '2026-12-12', n: 2 }, { door_id: 'w', day: '2026-12-13', n: 9 }, { door_id: 'f', day: '2026-12-05', n: 7 }];
const lead = (o) => { const state = L.stateOf([Object.assign({ status: 'on', list_version: 1, ever_on: true, read_at: '2026-12-13T10:00:00Z', error: null }, o)]); return { state, places: L.placesOf(DOORS), days: DAYS }; };
const withLeads = (leads, o, extra) => R.build(Object.assign({ devProjects: [dev], leads }, extra || {}), Object.assign({ today: '2026-12-13', nyToday: '2026-12-13' }, o));
const QUIET = 'A quiet week: nothing to report.', HEAD = />Leads<\/h2>/;
const fresh = withLeads(lead());
check('on and fresh: the heading, the note, and the line with its dates, all-from and the quiet door', [HEAD.test(fresh.html), /Counts only the places we track\./.test(fresh.html),
  /Casa Avenida: 4 people came in on their own from Dec 6 to 12, all from Casa Avenida&#39;s website\. No one has come in on their own from Casa Avenida&#39;s Facebook form since Dec 2\./.test(fresh.html),
  /usually/.test(fresh.html.split('>Leads<')[1]), fresh.html.indexOf('>New developments<') < fresh.html.indexOf('>Leads<')], [true, true, true, false, true]);
check('the read day\'s partial count and the day before the week stay out; no quiet-week line beside the block', [/13 people|\b9 people|Dec 13/.test(fresh.html.split('>Leads<')[1].split('Open the workspace')[0]), fresh.html.includes(QUIET)], [false, false]);
check('a development with no schedule still shows the block, and the New developments section is drawn too', [/No schedule linked yet/.test(fresh.html), /1 in work/.test(fresh.html)], [true, true]);
const noDev = withLeads(lead(), {}, { devProjects: [] });
check('no live development: the block has nothing to say, and the quiet-week line stays', [HEAD.test(noDev.html), noDev.html.includes(QUIET)], [false, true]);
const dormant = withLeads(lead(), {}, { devProjects: [Object.assign({}, dev, { status: 'dormant' })] });
check('a place tied to a dormant development gets no line', [/Casa Avenida:/.test(dormant.html), HEAD.test(dormant.html), dormant.html.includes(QUIET)], [false, false, true]);
const days1 = (d) => Object.assign(lead(), { days: d });
const one1 = withLeads(days1([{ door_id: 'w', day: '2026-12-08', n: 1 }]));
check('one person is "1 person", and "all from" the one place', /1 person came in on their own from Dec 6 to 12, all from/.test(one1.html), true);
const onlyQuiet = withLeads(Object.assign(lead(), { days: [] }));
check('nobody that week: the quiet sentence alone, no "0 people", no "usually"', [/Casa Avenida: No one has come in on their own from Casa Avenida&#39;s Facebook form since Dec 2\./.test(onlyQuiet.html), /0 people/.test(onlyQuiet.html)], [true, false]);
const allWell = withLeads(Object.assign(lead(), { days: [] }), {}, { devProjects: [dev] });
const calm = Object.assign(lead(), { places: L.placesOf([door({ id: 'w', last_lead_day: '2026-12-12' })]), days: [] });
check('on, fresh, nothing to say: no heading, no line, the quiet-week line returns', [HEAD.test(withLeads(calm).html), withLeads(calm, {}, { devProjects: [] }).html.includes(QUIET)], [false, true]);
const across = withLeads(lead(), { today: '2026-12-06', nyToday: '2026-12-06' }, { leads: Object.assign(lead({ read_at: '2026-12-06T10:00:00Z' }), { days: [{ door_id: 'w', day: '2026-11-29', n: 1 }, { door_id: 'w', day: '2026-12-05', n: 1 }] }) });
check('a week across a month names both months', /2 people came in on their own from Nov 29 to Dec 5/.test(across.html), true);
const stale = withLeads(lead({ read_at: '2026-12-10T10:00:00Z' }), { nyToday: '2026-12-13' }, { leads: Object.assign(lead({ read_at: '2026-12-10T10:00:00Z' }), { days: [{ door_id: 'w', day: '2026-12-08', n: 3 }, { door_id: 'f', day: '2026-12-04', n: 1 }] }) });
const staleBlock = stale.html.split('>Leads<')[1].split('Open the workspace')[0];
check('on but the read is over a day old: last updated, dated lines kept (week ends the day before the read), no door called quiet', [HEAD.test(stale.html), /Lead counts were last updated Dec 10\./.test(staleBlock),
  /4 people came in on their own from Dec 3 to 9/.test(staleBlock), /No one has come in/.test(staleBlock), stale.html.includes(QUIET)], [true, true, true, false, false]);
const staleNothing = withLeads(Object.assign(lead({ read_at: '2026-12-10T10:00:00Z' }), { days: [] }), { nyToday: '2026-12-13' });
check('on, over a day old, nothing to say: the heading and the updated line, nothing else', [HEAD.test(staleNothing.html), /last updated Dec 10/.test(staleNothing.html), /came in/.test(staleNothing.html)], [true, true, false]);
const edge = withLeads(lead({ read_at: '2026-12-12T10:00:00Z' }), { nyToday: '2026-12-13' });
check('read yesterday (New York) is still fresh', /last updated/.test(edge.html), false);
const down = withLeads(lead({ status: 'changed', read_at: '2026-12-10T10:00:00Z' }), { nyToday: '2026-12-13' });
const downBlock = down.html.split('>Leads<')[1].split('Open the workspace')[0];
check('changed with a read three days old: the heading, the not-available sentence, no lines, no "last updated"', [HEAD.test(down.html), /Lead counts aren&#39;t available right now\./.test(downBlock), /came in|since|last updated/.test(downBlock), down.html.includes(QUIET)], [true, true, false, false]);
check('counts that were on and aren\'t now take precedence however fresh the read', /aren&#39;t available/.test(withLeads(lead({ status: 'saved', read_at: '2026-12-13T09:00:00Z' })).html), true);
check('never on: nothing at all', [HEAD.test(withLeads(lead({ status: 'saved', ever_on: false })).html), withLeads(lead({ status: 'new', ever_on: false, read_at: null }), {}, { devProjects: [] }).html.includes(QUIET)], [false, true]);
check('a failed read (null) draws nothing and the email is still built', [HEAD.test(withLeads(null).html), /Open the workspace/.test(withLeads(null).html)], [false, true]);
check('a market edition has no lead block', [HEAD.test(withLeads(lead(), { market: 'FL' }).html), /Leads<\/h2>|Lead counts/.test(withLeads(calm, { market: 'FL' }).html)], [false, false]);
check('no banned words in the block', /\bdoor\b|\bsource\b|helper/i.test(fresh.html.split('>Leads<')[1].split('Open the workspace')[0]), false);

/* sending: the raw message, the Sunday slot, and one send to Matt */
const G = require('../helper/mail/gmail.js');
const raw = G.mime({ to: ['matthew@gvcrealestateteam.com'], subject: 'GVC week to Nov 8 · New Jersey', html: '<p>Hi</p>' });
check('the message: from GVC Workspace at Matt address, replies to Matt, the subject encoded', [/^From: GVC Workspace <matthew@gvcrealestateteam.com>/.test(raw), /Reply-To: matthew@gvcrealestateteam.com/.test(raw),
  /Subject: =\?UTF-8\?B\?/.test(raw), Buffer.from(raw.split('\r\n\r\n')[1], 'base64').toString()], [true, true, true, '<p>Hi</p>']);
const { due } = require('../helper/schedule.js');
const at = s => new Date(s), ran = { de: at('2026-11-08T07:00:00'), scan: at('2026-11-08T02:00:00'), backup: at('2026-11-08T02:30:00') };
check('Sunday 18:00: the email is due once, and not before, nor on Monday', [
  due(at('2026-11-08T17:59:00'), ran, { weekly: true }), due(at('2026-11-08T18:01:00'), ran, { weekly: true }),
  due(at('2026-11-08T18:30:00'), Object.assign({ weekly: at('2026-11-08T18:01:00') }, ran), { weekly: true }),
  due(at('2026-11-09T19:00:00'), Object.assign({}, ran, { de: at('2026-11-09T07:00:00'), scan: at('2026-11-09T02:00:00'), backup: at('2026-11-09T02:30:00') }), { weekly: true }),
  due(at('2026-11-08T18:01:00'), ran, {})], [[], ['weekly'], [], [], []]);
(async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'weekly-')), sent = [];
  const db = { rpc: async () => ({ ok: true, stopped: false }), select: async t => t === 'properties' ? [prop()] : [] };
  const r = await R.sendWeekly({ cfg: { home }, client: db, mail: { send: async m => { sent.push(m); return 'id1'; } }, today: '2026-11-02' });
  check('sendWeekly: one email, to Matt alone, and the time kept', [sent.length, sent[0].to, /1 Test St/.test(sent[0].html), r.id, !!R.lastSent({ home })], [1, ['matthew@gvcrealestateteam.com'], true, 'id1', true]);
  await R.sendWeekly({ cfg: { home, weeklyTo: ['a@x.com', 'b@x.com'] }, client: db, mail: { send: async m => { sent.push(m); return 'id2'; } }, today: '2026-11-02' });
  check('weeklyTo in the config adds people', sent[1].to, ['a@x.com', 'b@x.com']);
  check('no word about the newsletter while it is switched off', /newsletter/i.test(sent[0].html), false);
  {
    const nh = fs.mkdtempSync(path.join(os.tmpdir(), 'weekly-n-')), now = new Date('2027-01-10T23:00:00Z'), got = [];
    const put = (f, d) => fs.writeFileSync(path.join(nh, f), JSON.stringify(d));
    const mail = { send: async m => { got.push(m.html); return 'n'; } };
    put('newsletter-on.json', { on: true }); put('newsletter-run.json', { day: '2027-01-10', first: '2026-12-22', lastGood: '2027-01-10', over: 0, stuck: 0, unreadable: 0 });
    await R.sendWeekly({ cfg: { home: nh }, client: db, mail, now, today: '2027-01-10' });
    put('newsletter-run.json', { day: '2027-01-10', first: '2026-12-22', lastGood: '2027-01-10', over: 14, stuck: 0, unreadable: 0 });
    await R.sendWeekly({ cfg: { home: nh }, client: db, mail, now, today: '2027-01-10' });
    check('the newsletter line shows only when something is wrong', got.map(h => /Delray newsletter sign-ups: 14 came at once/.test(h)), [false, true]);
    check('a market edition never carries it', /newsletter/i.test(R.build({ properties: [], pitches: [], devProjects: [], changes: [], documents: [], newsletter: 'Delray newsletter sign-ups: x' }, { now, today: '2027-01-10', nyToday: '2027-01-10', market: 'NYC' }).html), false);
  }
  /* the lead tables as the helper reads them: counts only, the week's days only, and a table that can't be read means no lines */
  const asked = [];
  const fakeLeads = (o) => ({ select: async (t, match, cols, opts) => {
    asked.push({ t, cols, opts });
    if (o.fail === t) throw new Error('relation "' + t + '" does not exist');
    return t === 'properties' ? [prop()] : t === 'dev_projects' ? [dev] : t === 'lead_state' ? (o.state || [{ status: 'on', list_version: 1, ever_on: true, read_at: '2026-12-13T10:00:00Z', error: null }])
      : t === 'lead_doors' ? DOORS : t === 'lead_days' ? DAYS : []; } });
  const sendLeads = async o => { const m = []; await R.sendWeekly({ cfg: { home }, client: fakeLeads(o), mail: { send: async x => { m.push(x); return 'i'; } }, today: '2026-12-13', nyToday: '2026-12-13' }); return m[0]; };
  const good = await sendLeads({});
  check('sendWeekly with the lead tables: the lines are in, to Matt alone, and the doors read only its listed columns', [/4 people came in on their own from Dec 6 to 12/.test(good.html), good.to,
    asked.filter(a => a.t === 'lead_doors')[0].cols, asked.filter(a => a.t === 'lead_days')[0].opts.where], [true, ['matthew@gvcrealestateteam.com'],
    'id,label,dev_project_id,paused,unnamed,last_lead_day,lead_days_ever,usual_gap_days', ['day=gte.2026-12-06', 'day=lte.2026-12-12']]);
  for (const t of ['lead_state', 'lead_doors', 'lead_days']) {
    const mail = await sendLeads({ fail: t });
    check('a failed read of ' + t + ': the email still sends, and says the counts are missing', [!!mail, /The lead counts couldn't be read/.test(mail.html), /came in on their own/.test(mail.html)], [true, true, false]);
  }
  asked.length = 0;
  const never = await sendLeads({ state: [{ status: 'new', list_version: 1, ever_on: false, read_at: null, error: null }] });
  check('never on: nothing else is read and nothing is drawn', [asked.filter(a => /^lead_(doors|days)$/.test(a.t)).length, />Leads<\/h2>/.test(never.html)], [0, false]);
  const noRow = await sendLeads({ state: [] });
  check('no state row: nothing drawn', />Leads<\/h2>/.test(noRow.html), false);
  /* stage 11d part 2: the week's showings. 2026-12-20 is a Sunday; the email goes at 6 PM, 23:00 UTC */
  const NOW = new Date('2026-12-20T23:00:00Z'), SUN = { today: '2026-12-20', nyToday: '2026-12-20', now: NOW };
  const quiet = o => prop(Object.assign({ stage: 'Live', milestones: {} }, o));
  const evt = (key, start, o) => Object.assign({ event_key: key, kind: 'listing_showing', starts_at: start, ends_at: null, cancelled: false, market: 'NJ', property_id: 'p1', notes_feedback: [] }, o);
  const wrote = (n, day, o) => Object.assign({ id: n, event_key: 'typed:' + n, property_id: 'p1', shown_on: day, separate: false, created_at: day + 'T20:00:00Z', shown_by: 'Pat Example' }, o);
  const words = html => html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ');
  const showing = (sh, rows, o) => words(R.build(Object.assign({ properties: [quiet()], showings: Object.assign({ events: [], typed: [], feedback: [] }, sh) }, rows), Object.assign({}, SUN, o)).html);
  const two = showing({ events: [evt('a', '2026-12-18T15:00:00Z'), evt('old', '2026-12-10T15:00:00Z')], typed: [wrote('1', '2026-12-16')], feedback: [{ event_key: 'a', text: 'SECRET WORDS', created_at: '2026-12-19T00:00:00Z' }] });
  check('showings: the count and how many of this week\'s need feedback (an older one that waits is not counted)', [/1 Test St: 2 showings, 1 needs feedback/.test(two), /SECRET|Pat/.test(two), two.includes(QUIET)], [true, false, false]);
  check('showings: 2 need feedback; one showing; the second number left off at 0', [/2 showings, 2 need feedback/.test(showing({ typed: [wrote('1', '2026-12-16'), wrote('2', '2026-12-17')] })),
    /1 Test St: 1 showing(?!,|s)/.test(showing({ events: [evt('a', '2026-12-18T15:00:00Z', { notes_feedback: [{ text: 'NOTE WORDS' }] })] })), /NOTE WORDS/.test(showing({ events: [evt('a', '2026-12-18T15:00:00Z', { notes_feedback: [{ text: 'NOTE WORDS' }] })] }))], [true, true, false]);
  check('showings: none, or never read: no section', [/Showings/.test(showing({})), /Showings/.test(words(R.build({ properties: [quiet()], showings: null }, SUN).html))], [false, false]);
  const d1 = o => Object.assign({}, dev, { market: 'NJ' }, o);
  check('showings: a development\'s unit stays out; a one-house development is listed by its house', [
    /Showings/.test(showing({ typed: [wrote('1', '2026-12-16')] }, { properties: [quiet({ dev_project_id: 'd1' })], devProjects: [d1()] })),
    /Casa Avenida: 1 showing/.test(showing({ typed: [wrote('1', '2026-12-16')] }, { properties: [quiet({ dev_project_id: 'd1' })], devProjects: [d1({ house_listing_id: 'p1' })] }))], [false, true]);
  const both = { typed: [wrote('1', '2026-12-16'), wrote('2', '2026-12-16', { property_id: 'p2' })] }, twoProps = { properties: [quiet(), quiet({ id: 'p2', slug: '2-test-st', label: '2 Test St', market: 'NYC', core: { address: '2 Test St' } })] };
  check('showings: a market\'s edition holds its own', [/2 Test St: 1/.test(showing(both, twoProps)), /1 Test St: 1/.test(showing(both, twoProps, { market: 'NJ' })), /2 Test St/.test(showing(both, twoProps, { market: 'NJ' }))], [true, true, false]);
  check('endOfDay: the last second of the New York day, winter and summer', [R.endOfDay('2026-12-20').toISOString(), R.endOfDay('2026-07-05').toISOString()], ['2026-12-21T04:59:59.000Z', '2026-07-06T03:59:59.000Z']);
  // the reads: the fake database keeps to the bounds it is given
  const T = { calendar_events: [evt('sun', '2026-12-20T19:00:00Z'), evt('later', '2026-12-21T00:30:00Z'), evt('past', '2026-12-04T15:00:00Z')], typed_showings: [wrote('1', '2026-12-06'), wrote('9', '2026-12-05')], showing_feedback: [{ event_key: 'other', property_id: 'p9', created_at: '2026-12-20T21:00:00Z' }, { event_key: 'sun', property_id: 'p1', created_at: '2026-12-20T21:00:00Z' }] };
  // through the helper's own client (it refuses a filter it doesn't know), over a made-up server that applies the filters it is sent
  const seen = [], dbS = fail => require('../helper/supabase.js').createClient({ supabaseUrl: 'https://example.invalid', publishableKey: 'k', helperEmail: 'h@example.com', helperPassword: 'x' }, { fetch: async url => {
    const u = new URL(url), t = u.pathname.split('/').pop(), res = (b, ok) => ({ ok: ok !== false, status: ok === false ? 400 : 200, json: async () => b });
    if (t === 'token') return res({ access_token: 'a', refresh_token: 'r' });
    seen.push({ t, cols: u.searchParams.get('select') });
    if (t === fail) return res({ message: 'down' }, false);
    const val = (r, k) => /_at$/.test(k) ? Date.parse(r[k]) : String(r[k]), as = (k, v) => /_at$/.test(k) ? Date.parse(v) : v;
    const rows = t === 'properties' ? [quiet()] : T[t] || [];
    return res(rows.filter(r => [...u.searchParams].every(([k, v]) => { const m = /^(eq|gte|lte|in)\.(.*)$/.exec(v); if (!m) return true;
      return m[1] === 'eq' ? String(r[k]) === m[2] : m[1] === 'in' ? m[2].slice(1, -1).split(',').includes(String(r[k])) : m[1] === 'gte' ? val(r, k) >= as(k, m[2]) : val(r, k) <= as(k, m[2]); })));
  } });
  const got = (await R.readRows(dbS(), NOW)).showings;
  check('readRows: the 15 days ending at the instant, and the feedback on those', [got.events.map(e => e.event_key), got.typed.map(e => e.id), got.feedback.map(f => f.event_key)], [['sun'], ['1'], ['sun']]);
  check('readRows: no title, place, name or feedback text is asked for', seen.filter(a => /calendar_events|typed_showings|showing_feedback/.test(a.t)).some(a => /title|location|shown_by|\btext\b|by_initials|agent/.test(a.cols)), false);
  const mails = [], send = (db, o) => R.sendWeekly(Object.assign({ cfg: { home }, client: db, mail: { send: async m => { mails.push(words(m.html)); return 'i'; } }, today: '2026-12-20', nyToday: '2026-12-20', now: NOW }, o));
  await send(dbS());
  check('sendWeekly at 6 PM on a Sunday finds that Sunday\'s showing', /1 Test St: 1 showing(?!,|s)/.test(mails[0]), true);
  for (const t of ['calendar_events', 'typed_showings', 'showing_feedback']) { await send(dbS(t)); check('a failed read of ' + t + ': the email sent by hand goes, and says so', /Showings.*This week's showings couldn't be read/.test(mails.pop()), true); }
  for (const [t, say] of [['lead_state', /The lead counts couldn't be read/], ['documents', /The pieces we made couldn't be read/]]) { await send(dbS(t)); check('a failed read of ' + t + ' is said', say.test(mails.pop()), true); }
  { // the app's own: a try every ten minutes, six for a part, eighteen without the listings (weekly/wait.js)
    const fs = require('fs'), path = require('path'), sentFile = path.join(home, 'weekly-sent.json'), fresh = () => fs.rmSync(sentFile, { force: true });
    const at = m => new Date(new Date(2026, 11, 20, 18, 0).getTime() + m * 60000), { lapsed } = require('../helper/weekly/wait.js'), { weeklySlot } = require('../helper/schedule.js');
    let waits = {}, n0 = mails.length, reads; const sentNow = () => mails.length - n0, last = () => mails[mails.length - 1];
    const go = (db, m, more) => send(db, Object.assign({ waits, now: at(m) }, more)).then(r => (r.held ? 'held' : r.skipped || r.aborted || 'sent'), e => 'failed: ' + e.message);
    const start = () => { fresh(); waits = {}; n0 = mails.length; };
    start();
    check('a part that fails: it waits, and nothing is sent or written down', [await go(dbS('documents'), 0), sentNow(), fs.existsSync(sentFile)], ['held', 0, false]);
    seen.length = 0; check('nothing is read again for ten minutes', [await go(dbS(), 1), await go(dbS(), 9), seen.length], ['held', 'held', 0]);
    check('read at last: it goes whole, once', [await go(dbS(), 10), sentNow(), /couldn't be read/.test(last()), await go(dbS(), 11), sentNow()], ['sent', 1, false, 'Already sent this Sunday.', 1]);
    start(); const six = []; for (let k = 0; k < 6; k++) six.push(await go(dbS('documents'), k * 10));
    check('the sixth try goes and says which part is missing', [six, sentNow(), /The pieces we made couldn't be read/.test(last())], [['held', 'held', 'held', 'held', 'held', 'sent'], 1, true]);
    start(); check('a computer that slept five hours after one try has tried twice, not for an hour', [await go(dbS('documents'), 0), await go(dbS('documents'), 300), sentNow()], ['held', 'held', 0]);
    start(); const must = []; for (let k = 0; k < 18; k++) must.push((await go(dbS('properties'), k * 10)).slice(0, 6));
    check('without the listings there is no email: eighteen tries, then a failure the app reports', [must.filter(x => x === 'held').length, must[17], sentNow()], [17, 'failed', 0]);
    // it was first tried late: it goes, or fails, before Monday 18:00 and is never just dropped
    start(); check('first tried twelve minutes before its time runs out: it goes as it is', [await go(dbS('documents'), 1428), sentNow()], ['sent', 1]);
    start(); check('and without the listings it is a failure at once', (await go(dbS('properties'), 1428)).slice(0, 6), 'failed');
    start(); await go(dbS('documents'), 1400); const why = lapsed(waits, at(1441), weeklySlot);
    check('asleep past its time: said once, and only once it is over', [lapsed(waits, at(1410), weeklySlot), /^It didn't go this Sunday: documents/.test(why), lapsed(waits, at(1442), weeklySlot)], [null, true, null]);
    { const { noteIn, waiting } = require('../helper/weekly/wait.js'), file = path.join(home, 'wait-note.json'), slot = weeklySlot(at(0)), a = noteIn(file);
      waiting(a, 'a test', slot, at(0)).failed('the listings'); const b = noteIn(file);
      check('the app restarted while it waited: the note is still there, so nothing is read for ten minutes, and it is told when its time is up', [b.tries, waiting(b, 'a test', slot, at(5)).resting(), lapsed(b, at(60), weeklySlot), /^It didn't go this Sunday: the listings/.test(lapsed(b, at(2 * 1440), weeklySlot)), lapsed(noteIn(file), at(2 * 1440), weeklySlot)], [1, true, null, true, null]);
      waiting(a, 'a test', slot, at(0)).failed('the listings'); check('asleep until the next Sunday: last week\'s is still told', /^It didn't go/.test(lapsed(noteIn(file), at(7 * 1440 + 5), weeklySlot)), true);
      waiting(a, 'a test', slot, at(0)).over(); fs.writeFileSync(file + 'x', 'not a note'); check('sent: nothing to tell; a note that can\'t be read is an empty one', [noteIn(file).tries, Object.keys(noteIn(file + 'x'))], [0, []]); }
    start(); await go(dbS('documents'), 0); waits.tries = 5; n0 = mails.length;
    check('the next Sunday starts afresh', [await go(dbS('documents'), 7 * 1440), waits.tries, sentNow()], ['held', 1, 0]);
    start(); await go(dbS('documents'), 0); await send(dbS(), { now: at(5) });
    check('sent by hand while it waited: the app doesn\'t send it again', [await go(dbS(), 10), sentNow()], ['Already sent this Sunday.', 1]);
    start(); let out = ''; const fails = e => ({ mail: { send: async () => { out = fs.existsSync(sentFile) ? 'written first' : 'not written'; throw e; } } });
    check('no answer from Gmail: written down before it goes, so a restart never sends it twice', [(await go(dbS(), 0, fails(new Error('no answer')))).slice(0, 6), out, fs.existsSync(sentFile)], ['failed', 'written first', true]);
    start(); check('one that certainly didn\'t go isn\'t written down as sent', [(await go(dbS(), 0, fails(Object.assign(new Error('signed out'), { notSent: true })))).slice(0, 6), fs.existsSync(sentFile)], ['failed', false]);
    fs.writeFileSync(sentFile, '{"at":"2026-12-13T23:00:00.000Z"}'); await go(dbS(), 0, fails(Object.assign(new Error('signed out'), { notSent: true })));
    check('and the week before\'s line is put back', fs.readFileSync(sentFile, 'utf8'), '{"at":"2026-12-13T23:00:00.000Z"}');
    start();
    // the app itself: the note is kept between minutes, and a job that lapsed is a failure the heartbeat tells
    const { createRunner } = require('../helper/runner.js'); let over = false;
    const job = async () => ({ ok: true, held: true }); job.lapsed = () => (over ? (over = false, 'It didn\'t go') : null);
    const quietLast = { weekly: null, de: at(1), scan: at(1), backup: at(1) }, run = createRunner({ jobs: { weekly: job }, last: quietLast });
    await run.tick(at(2)); const one = run.lastRuns().weekly; over = true; await run.tick(at(1445));
    check('the app records a lapsed email as failed', [one === undefined, (run.lastRuns().weekly || {}).ok, (run.lastRuns().weekly || {}).error], [true, false, 'It didn\'t go']);
    const src = fs.readFileSync(path.join(__dirname, '..', 'helper', 'runner.js'), 'utf8');
    check('both Sunday jobs hand over their note and say when they lapsed', [/sendWeekly\(\{ cfg, client, mail, waits \}\)/.test(src), /sendTeam\(\{ cfg, client, mail, waits \}\)/.test(src), (src.match(/\.lapsed = at =>/g) || []).length], [true, true, 2]);
  }
  const back = await R.readRows(dbS(), R.endOfDay('2026-12-06'));
  check('a past date shows that week (the day itself is not waited on yet)', /1 Test St: 3 showings, 2 need feedback/.test(words(R.build(back, { today: '2026-12-06', now: R.endOfDay('2026-12-06') }).html)), true);
  console.log('\n' + pass + ' passed' + (fail ? ', ' + fail + ' failed' : ''));
  process.exit(fail ? 1 : 0);
})();
