/* node scripts/test-old-price.js : which pieces still show the old price after a change, or may (assets/js/old-price.js) */
'use strict';
const P = require('../assets/js/old-price.js'), ST = require('../assets/js/piece-stale.js'), PJ = require('../assets/js/piece-job.js');
let pass = 0; const bad = [];
const check = (n, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else bad.push(n + '\n    got  ' + a + '\n    want ' + b); };
const NOW = Date.parse('2026-08-30T16:00:00Z'), AT = '2026-08-24T15:00:00Z', BEFORE = '2026-08-02T15:00:00Z', SAME = '2026-08-24T18:00:00Z', AFTER = '2026-08-26T15:00:00Z';
const row = (o, core) => Object.assign({ id: 'p1', kind: 'sale', market: 'NYC', stage: 'Live', de_listing_id: '9', core: Object.assign({ address: '1 Test St', unit: '1A', price: 900 }, core), scan: { pieces: {} }, milestones: { listedOn: '2026-07-01' } }, o);
const ch = (at, was, to, o) => Object.assign({ property_id: 'p1', field: 'price', at, old_value: was, new_value: to }, o);
const CUT = [ch(AT, 1000, 900)];
const day = (c, r) => { const x = P.change(c, r || row()); return x && x.at; };

/* ---------- which change ---------- */
check('one cut', day(CUT), AT);
check('text and number, commas and a dollar sign', day([ch(AT, '$1,000', '900')]), AT);
check('both sources wrote the same cut: its first day', day([ch(AFTER, 1000, 900), ch(AT, 1000, 900)]), AT);
check('the same figure written again is no change', day([ch(AT, 1000, 900), ch(AFTER, '900', 900)]), AT);
check('two cuts: the last', day([ch(BEFORE, 1100, 1000), ch(AT, 1000, 900)]), AT);
check('a cut undone: the day it was put back', day([ch(BEFORE, 900, 800), ch(AT, 800, 900)]), AT);
check('the newest row ends somewhere else: no day', day([ch(AT, 1000, 950)]), null);
check('a first price is no change', day([ch(AT, null, 900)]), null);
check('emptied and typed again at a new price: the day it was typed', day([ch(BEFORE, 1000, null), ch(AT, null, 900)]), AT);
check('emptied twice on the way', day([ch('2026-08-01T12:00:00Z', 1000, null), ch(BEFORE, null, 950), ch(SAME, 950, null), ch(AFTER, null, 900)]), AFTER);
check('emptied and typed again at the same price is no change', day([ch(BEFORE, 900, null), ch(AT, null, 900)]), null);
check('a cut, then emptied and typed again the same: the cut\'s own day', day([ch(BEFORE, 1000, 900), ch(SAME, 900, null), ch(AFTER, null, 900)]), BEFORE);
check('no rows, no price', [day([]), day(CUT, row({}, { price: null }))], [null, null]);
check('another listing\'s row, another fact\'s', day([ch(AT, 1000, 900, { property_id: 'p2' }), ch(AT, 1000, 900, { field: 'originalPrice' }), ch(AT, 1000, 900, { property_id: undefined, dev_project_id: 'd1' })]), null);
check('a typo after a cut keeps the cut\'s day', day([ch(AT, 1000, 90), ch(AFTER, 90, 900, { no_rebuild: true })]), AT);
check('a typo alone is no change', day([ch(AT, 1000, 900, { no_rebuild: true })]), null);
check('a typo that puts the old one back is no change', day([ch(AT, 900, 800), ch(AFTER, 800, 900, { no_rebuild: true })]), null);
const rent = core => row({ kind: 'rental' }, Object.assign({ price: 4500 }, core));
check('a rental by its price rows', day([ch(AT, 5000, 4500)], rent()), AT);
check('a rental with its rent typed', day([ch(BEFORE, 5000, 4800, { field: 'rent' }), ch(AT, 4800, 4500, { field: 'rent' })], rent({ price: 5000, rent: 4500 })), AT);
check('a rent typed for the first time: the old one is the price it was read from', day([ch('2026-07-02T12:00:00Z', null, 5000), ch(AT, null, 4500, { field: 'rent' })], rent({ price: 5000, rent: 4500 })), AT);

/* ---------- the pieces ---------- */
const made = (tool, r, o) => ({ tool, built_from: PJ.builtFrom(tool, {}, r, { photos: [] }), built_at: BEFORE, output: Object.assign({ name: tool + '.pdf', madeAt: BEFORE, via: 'helper' }, o) });
const f = (name, modified, o) => Object.assign({ name, modified }, o);
const run = (o, r, changes) => {
  r = r || row(); const docs = o.docs || [], docOf = t => docs.find(d => d.tool === t) || null, pieces = o.pieces || {};
  const judge = t => ST.stale(docOf(t), r, { fileFound: !!(pieces[t.replace(/-.*/, '')] || []).length });
  return P.list(Object.assign({ row: r, changes: changes || CUT, now: NOW, live: true, judge, docOf }, o, { pieces }));
};
const said = x => x && { old: x.old.map(p => p.tool), check: x.check.map(p => p.tool + (p.at ? '' : ' ?')), unread: x.unread };
const was = row({}, { price: 1000 });
check('no piece at all', run({}), null);
check('made before the cut', said(run({ docs: [made('brochure', was)], pieces: { brochure: [f('brochure.pdf', BEFORE)] } })), { old: ['brochure'], check: [], unread: false });
check('made after it', run({ docs: [made('brochure', row())], pieces: { brochure: [f('brochure.pdf', BEFORE)] } }), null);
check('ours was put away or deleted: nothing out there has the old price; last night\'s scan alone doesn\'t prove it; a renamed one is to be checked', [run({ docs: [made('brochure', was)] }), said(run({ docs: [made('brochure', was)], live: false })).old, said(run({ docs: [made('brochure', was)], pieces: { brochure: [f('renamed.pdf', BEFORE)] } }))], [null, ['brochure'], { old: [], check: ['brochure'], unread: false }]);
check('only its photos moved on', run({ docs: [Object.assign(made('brochure', row()), { built_from: Object.assign(PJ.builtFrom('brochure', {}, row(), { photos: [] }), { agents: ['x'] }) })] }), null);
check('Drive couldn\'t be read just now: it says so, whatever last night\'s scan showed', [said(run({ live: false, failed: true, pieces: {} })), run({ live: false, pieces: {} })], [{ old: [], check: [], unread: true }, null]);
check('a hand-made file: before, the same day, after', [BEFORE, SAME, AFTER].map(d => said(run({ pieces: { brochure: [f('mine.pdf', d)] } }))), [{ old: [], check: ['brochure'], unread: false }, { old: [], check: ['brochure'], unread: false }, null]);
check('a hand-made file with no date', said(run({ pieces: { brochure: [f('mine.pdf', null)] } })).check, ['brochure ?']);
const g = { clock: 'google' }, scanned = list => row({ scan: { pieces: { brochure: list } } });
check('Google\'s later date alone doesn\'t clear it', said(run({ pieces: { brochure: [f('mine.pdf', AFTER, g)] } })).check, ['brochure ?']);
check('with last night\'s scan saying so too, it does', run({ pieces: { brochure: [f('mine.pdf', AFTER, g)] } }, scanned([f('mine.pdf', AFTER)])), null);
check('the scan has the old day, or two of that name', [[f('mine.pdf', BEFORE)], [f('mine.pdf', AFTER), f('mine.pdf', AFTER)]].map(s => said(run({ pieces: { brochure: [f('mine.pdf', AFTER, g)] } }, scanned(s))).check), [['brochure ?'], ['brochure ?']]);
check('our old one, then a hand-made one before the cut, and after it', ['2026-08-10T12:00:00Z', AFTER].map(d => said(run({ docs: [made('brochure', was)], pieces: { brochure: [f('brochure.pdf', BEFORE), f('mine.pdf', d)] } }))), [{ old: [], check: ['brochure'], unread: false }, null]);
check('a design file saved later doesn\'t take its place', said(run({ docs: [made('brochure', was)], pieces: { brochure: [f('brochure.pdf', BEFORE), f('work.ai', AFTER), f('work.indd', AFTER)] } })).old, ['brochure']);
check('a picture in the piece\'s own folder can be the piece; one further down can\'t', ['Marketing/Brochure/p.jpg', 'Brochure/Links/p.jpg', 'Brochure/Design/p.png'].map(p => !!run({ docs: [made('brochure', was)], pieces: { brochure: [f('brochure.pdf', BEFORE), f(p.split('/').pop(), AFTER, { path: p })] } })), [false, true, true]);
check('Archive never counts', run({ pieces: { brochure: [f('mine.pdf', BEFORE, { archived: true })] } }), null);
check('one postcard line, never the sold card\'s file', [said(run({ pieces: { postcard: [f('card.pdf', BEFORE)] } })).check, run({ docs: [made('postcard-sold', row({}, { closePrice: 950 }))], pieces: { postcard: [f('postcard-sold.pdf', BEFORE)] } })], [['postcard-listed'], null]);
const cards = (o, ...names) => said(run(Object.assign({ pieces: { postcard: [f('postcard-listed.pdf', BEFORE)].concat(names.map(n => f(n, AFTER))) } }, o))), ourCard = { docs: [made('postcard-listed', was)] };
check('our old card is there by its own name', cards(ourCard).old, ['postcard-listed']);
['Just Sold.pdf', '1 Test St JustSold front.jpg', 'coming-soon.pdf', 'Open House Card.pdf', 'In_Contract.pdf', 'Just Leased.pdf'].forEach(x => check('a newer "' + x + '" never stands for the Just Listed card: ours, and a hand-made one', [cards(ourCard, x).old, cards({}, x).check], [['postcard-listed'], ['postcard-listed']]));
check('a newer card that doesn\'t say which it is: ours may still be in use', cards(ourCard, 'card v2.pdf'), { old: [], check: ['postcard-listed ?'], unread: false });
check('a newer Just Listed, Just Reduced or New Price card takes its place', ['Just Listed v2.pdf', 'JustReduced.pdf', 'New Price.pdf', 'Just Listed - Open House Sunday.pdf'].map(x => cards(ourCard, x)), [null, null, null, null]);
check('other cards alone are no Just Listed card', run({ pieces: { postcard: [f('Just Sold.pdf', BEFORE), f('Coming Soon.pdf', BEFORE)] } }), null);
check('a rental has no postcard', run({ pieces: { postcard: [f('card.pdf', BEFORE)] } }, rent(), [ch(AT, 5000, 4500)]), null);
check('a sign prints no price', run({ pieces: { signage: [f('sign.pdf', BEFORE)] } }), null);

check('added and marked current', said(run({ docs: [{ tool: 'brochure', built_at: AFTER, output: { via: 'added', name: 'mine.pdf', madeAt: AFTER } }], pieces: { brochure: [f('mine.pdf', BEFORE), f('back.pdf', AFTER)] } })).check, ['brochure']);

/* ---------- what it was made with never stands for it ---------- */
const old1 = f('brochure.pdf', BEFORE, { path: 'Brochure/brochure.pdf' }), later = p => f(p.split('/').pop(), AFTER, { path: p });
check('a newer PDF in Links, Design or an old folder: the old one is still said, ours and a hand-made one', ['Brochure/Links/logo.pdf', 'Brochure/Design/draft.pdf', 'Brochure/2 - Design/v2/draft.pdf', 'Marketing/Brochure/Working Files/a.pdf', 'Brochure/Old/b.pdf'].map(p =>
  [said(run({ docs: [made('brochure', was)], pieces: { brochure: [old1, later(p)] } })).old, said(run({ pieces: { brochure: [old1, later(p)] } })).check]), Array(5).fill([['brochure'], ['brochure']]));
check('a newer finished one still takes its place, also one folder down or in a Design folder that holds the brochure folder', ['Brochure/new.pdf', 'Brochure/Final/new.pdf', 'Design/Brochure/new.pdf'].map(p => run({ pieces: { brochure: [old1, later(p)] } })), [null, null, null]);
const night = (list, o, r) => run(Object.assign({ live: false, pieces: { brochure: list } }, o), r || row({ scan: { pieces: { brochure: list }, marks: 1 } })), blind = (list, o) => night(list, o, row({ scan: { pieces: { brochure: list } } }));
const B = f('brochure.pdf', BEFORE), N = (n, o) => f(n, AFTER, o), ours = { docs: [made('brochure', was)] };
check('design and source folders by any name the team might use', ['Brochure Design', 'Design Assets', 'Design - v2', 'InDesign', 'Links & Fonts', 'Brochure Links', 'Source Files', 'Working Docs', 'Old Versions', 'Archive 2026', '_Archive', 'Old Price', 'Old Brochure 2025', 'Art Links', 'Photos'].filter(d => !run({ pieces: { brochure: [old1, later('Brochure/' + d + '/x.pdf')] } })), []);
check('a name that only sounds like one is a normal folder', ['Old Mill Rd', 'Old Bridge', 'Brochure v2', 'Final', 'Designer Showcase', 'Linkside Ave', 'New Design', 'Final Design', '2027 Design', 'Design District', 'Design - Final', 'Approved Designs', 'Photo Finals', 'Source One Printing', 'Link St', 'Smart Links'].filter(d => run({ pieces: { brochure: [old1, later('Brochure/' + d + '/x.pdf')] } })), []);
check('an old brochure alone in a folder called Final Design is still said', said(run({ pieces: { brochure: [f('B.pdf', BEFORE, { path: 'Brochure/Final Design/B.pdf' })] } })).check, ['brochure']);
check('an old picture a folder down is the only one there: said, live and from the scan; a newer one, or one in Photos, is not', [run({ pieces: { brochure: [f('p.jpg', BEFORE, { path: 'Brochure/Final/p.jpg' })] } }), night([f('p.jpg', BEFORE, { under: true })]), night([f('p.jpg', AFTER, { under: true })]), run({ pieces: { brochure: [f('p.jpg', BEFORE, { path: 'Brochure/Photos/p.jpg' })] } })].map(x => x && said(x).check), [['brochure'], ['brochure'], null, null]);
check('last night\'s scan marks them: the old one is said', [night([B, N('logo.pdf', { work: true })]), night([B, N('p.jpg', { under: true })]), night([B, N('logo.pdf', { work: true })], ours)].map(said), [0, 1].map(() => ({ old: [], check: ['brochure'], unread: false })).concat([{ old: ['brochure'], check: [], unread: false }]));
check('a newer finished one in a marked scan: nothing to say', night([B, N('new.pdf')]), null);
check('a scan from before the marks can\'t tell, and says so: ours, a hand-made one, and five files that hide it', [blind([B, N('logo.pdf')], ours), blind([B, N('logo.pdf')]), blind(['a', 'b', 'c', 'd', 'e'].map(n => N(n + '.ai')))].map(x => said(x).check), [['brochure ?'], ['brochure ?'], ['brochure ?']]);
check('but not of one at the top of the folder, one made at today\'s price, four design files, or while Drive is being read', [blind([N('Brochure.pdf', { top: true })]), blind([B, N('logo.pdf')], { docs: [made('brochure', row())] }), blind(['a', 'b', 'c', 'd'].map(n => N(n + '.ai'))), blind([B, N('logo.pdf')], { pending: true })], [null, null, null, null]);
check('Google\'s later date isn\'t backed by a file of that name in Links', said(run({ pieces: { brochure: [f('mine.pdf', AFTER, g)] } }, scanned([f('mine.pdf', AFTER, { work: true })]))).check, ['brochure ?']);

/* ---------- a sale and a rental in one folder ---------- */
{
  const two = (o, r) => said(run(Object.assign({ shares: true }, o), r)), flat = row({ kind: 'rental' }, { price: 4500 }), FLAT = [ch(AT, 5000, 4500)], RENTAL = 'brochure 1A rental.pdf';
  const flatWas = Object.assign({}, flat, { core: Object.assign({}, flat.core, { price: 5000 }) });
  check('a newer rental\'s beside the sale\'s old one: the sale\'s is still said, ours or made by hand', [two({ docs: [made('brochure', was)], pieces: { brochure: [f('brochure.pdf', BEFORE), f(RENTAL, AFTER)] } }), two({ pieces: { brochure: [f('mine.pdf', BEFORE), f(RENTAL, AFTER)] } })],
    [{ old: ['brochure'], check: [], unread: false }, { old: [], check: ['brochure'], unread: false }]);
  check('and the other way round: the rental\'s old one is never hidden by the sale\'s', [said(P.list({ row: flat, changes: FLAT, now: NOW, live: true, shares: true, judge: t => (t === 'brochure' ? { state: 'stale', changes: [{ field: 'price', was: 5000 }] } : null), docOf: t => t === 'brochure' ? made('brochure', flatWas, { name: RENTAL }) : null, pieces: { brochure: [f(RENTAL, BEFORE), f('1A for sale.pdf', AFTER)] } })),
    said(P.list({ row: flat, changes: FLAT, now: NOW, live: true, shares: true, judge: () => null, docOf: () => null, pieces: { brochure: [f(RENTAL, BEFORE), f('1A for sale.pdf', AFTER)] } }))], [{ old: ['brochure'], check: [], unread: false }, { old: [], check: ['brochure'], unread: false }]);
  check('a newer one that doesn\'t say whose it is: to be checked, never silence', [two({ docs: [made('brochure', was)], pieces: { brochure: [f('brochure.pdf', BEFORE), f('new.pdf', AFTER)] } }), two({ pieces: { brochure: [f('mine.pdf', BEFORE), f('new.pdf', AFTER)] } })],
    [{ old: [], check: ['brochure ?'], unread: false }, { old: [], check: ['brochure ?'], unread: false }]);
  check('one newer file alone, or a newer one that says it is this deal\'s: nothing to say', [two({ pieces: { brochure: [f('new.pdf', AFTER)] } }), two({ pieces: { brochure: [f('mine.pdf', BEFORE), f('1A for sale.pdf', AFTER)] } })], [null, null]);
  check('a folder of its own is judged as before, whatever a file is called', run({ pieces: { brochure: [f('mine.pdf', BEFORE), f(RENTAL, AFTER)] } }), null);
}

/* ---------- when it shows ---------- */
const hand = { pieces: { brochure: [f('mine.pdf', BEFORE)] } };
check('Prep and Active only', ['Prep', 'Live', 'Accepted offer', 'In contract', 'Sold', 'Off market', 'Archived'].map(s => !!run(hand, row({ stage: s }))), [true, true, false, false, false, false, false]);
const OLD = [ch('2026-05-01T12:00:00Z', 1000, 900)];
check('after 90 days a hand-made one is let go; a piece with another price isn\'t', [run({ pieces: { brochure: [f('mine.pdf', '2026-04-01T12:00:00Z')] } }, null, OLD), (x => [said(x).old, x.at])(run({ docs: [made('brochure', was)], pieces: { brochure: [f('brochure.pdf', BEFORE)] } }, null, OLD))], [null, [['brochure'], null]]);
const none = row({ scan: null });
check('a folder nobody could read, or isn\'t there', [said(run({ live: false }, none)), run({ live: false, pending: true }, none), run({ live: false }, none, [])], [{ old: [], check: [], unread: true }, null, null]);
check('a folder that was unlinked since last night\'s scan', said(run({ live: false, noFolder: true })), { old: [], check: [], unread: true });
check('records nobody could read', said(run({ docsUnread: true })), { old: [], check: [], unread: true });
check('a unit whose pieces sit with its development', run({ live: false, withDev: true }, none), null);
check('last night\'s scan says so', [run(Object.assign({ live: false }, hand)).lastNight, run(Object.assign({ live: false, pending: true }, hand)).lastNight, run(hand).lastNight], [true, false, false]);

/* ---------- the two sources, and posts ---------- */
const M3 = { list: [{ key: 'M3', code: 'M3', values: { asana: 950, de: 900 } }] }, two = (o, r) => { const x = run(o || {}, row(Object.assign({ match: M3 }, r)), []); return x && [x.differ, x.website, x.old.length + x.check.length, x.at]; };
check('the sources differ, with no change logged', two(), [true, true, 0, null]);
check('the website is said only for an Active sale Elliman still shows', [two({}, { stage: 'Prep' })[1], two({}, { de_listing_id: null })[1], two({}, { match: { list: M3.list.concat({ key: 'M9', code: 'M9', values: { lastSeen: '2026-08-01' } }) } })[1], two({}, { kind: 'rental' })[1]], [false, false, false, false]);
check('dismissed: nothing', two({}, { match: Object.assign({ dismissed: { M3: { values: M3.list[0].values } } }, M3) }), null);
const post = (d, o) => Object.assign({ property_id: 'p1', completed_at: d, fields: {} }, o), posts = [post(BEFORE), post(AFTER), post('2026-06-01T12:00:00Z'), post(null), post(BEFORE, { fields: { stage: 'Did Not Post' } }), post(BEFORE, { property_id: null })];
check('posts since it was listed and before the cut', [run(Object.assign({ posts }, hand)).posts, run(Object.assign({ posts }, hand), row({ milestones: {} })).posts], [1, 0]);
check('posts alone are no reason to show', run({ posts }), null);
check('no price and no file name leaves', /900|1000|mine/.test(JSON.stringify(run(hand))), false);

// the end of a change's day is New York's, whatever clock the device keeps: winter, summer, and the two days the clocks change
check('dayEnd: New York\'s midnight', ['2027-01-15T04:30:00Z', '2027-01-15T05:30:00Z', '2027-07-15T03:30:00Z', '2027-03-14T12:00:00Z', '2027-11-07T12:00:00Z'].map(t => new Date(P.dayEnd(t)).toISOString()),
  ['2027-01-15T04:59:59.999Z', '2027-01-16T04:59:59.999Z', '2027-07-15T03:59:59.999Z', '2027-03-15T03:59:59.999Z', '2027-11-08T04:59:59.999Z']);

console.log(pass + ' passed' + (bad.length ? ', ' + bad.length + ' failed\n\n  ' + bad.join('\n\n  ') : ''));
process.exit(bad.length ? 1 : 0);
