/* ============================================================
   Tests for assets/js/to-make.js (marketing's "To make next").
   Plain Node:  node scripts/test-to-make.js
   Made-up listings; nothing real.
   ============================================================ */
'use strict';

const T = require('../assets/js/to-make.js');
const W = require('../assets/js/workspace-data.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const TODAY = '2026-12-21', READ = '2026-12-21T09:00:00Z';
const f = (name, more) => Object.assign({ name, modified: '2026-12-01T00:00:00Z', archived: false }, more);
const list = (...steps) => [{ name: 'Marketing', steps: steps.map(([name, done]) => ({ name, done: !!done })) }];
const PIECES = { photos: [f('1.jpg')], floorplan: [f('plan.pdf')], showsheet: [f('sheet.pdf')] };
const COUNTS = (usable, raw) => ({ counts: { photos: { usable, raw: raw || 0 } } });

/* a finished New York co-op on the market: every piece there, every fact Elliman's own */
function listing(over) {
  over = over || {};
  const vals = Object.assign({ price: 1000000, beds: 2, baths: 2, halfBaths: 1, maintenance: 2000 }, over.vals);
  const src = over.src || {}, core = { propertyType: 'Co-op', agentIds: ['katie-cook'], facts: {} };
  Object.keys(vals).forEach(n => {
    if (vals[n] === null) return;
    core[n] = vals[n];
    core.facts[n] = { value: vals[n], source: 'DE', bySource: src[n] || { DE: vals[n] } };
    if (src[n]) core.facts[n].source = Object.keys(src[n])[0];
  });
  return Object.assign({ id: over.id || 'p1', slug: over.id || 'p1', label: over.label || '1 Example St - 1A', kind: 'sale', market: 'NYC', stage: 'Live', folder_state: 'linked', drive_folder: 'x',
    de_listing_id: '900001', de: Object.assign({ listingUrl: 'https://www.elliman.com/x/900001', pageFactsAt: READ, pageFactsPrice: vals.price },
      Object.fromEntries(['price', 'beds', 'baths', 'halfBaths', 'sqft'].map(n => [n, src[n] ? (src[n].DE === undefined ? null : src[n].DE) : vals[n] === undefined ? null : vals[n]])), over.de), match: { list: [] }, milestones: {}, version: 1,
    scan: { scannedAt: READ, pieces: PIECES, health: COUNTS(10) }, asana: { checklist: [] } }, over.row, { core: Object.assign(core, over.core) });
}
const jobsOf = (rows, documents, requests) => W.buildJobs({ properties: rows, documents: documents || [], changes: [], pitches: [], devProjects: [] }, TODAY, { requests: requests || [], agentName: x => x });
const itemsOf = (row, docs, requests) => T.items(row, jobsOf([row], docs, requests)[0], docs, TODAY).map(x => (x.next ? '*' : '') + x.text);
const factsOf = row => { const x = T.facts(row, jobsOf([row])[0], TODAY); return x && x.state + ': ' + x.text; };
const scan = (pieces, health) => ({ scan: { scannedAt: READ, pieces: Object.assign({}, PIECES, pieces), health: health || COUNTS(10) } });

/* ---------- what to make ---------- */
check('all there: nothing', itemsOf(listing()), []);
check('photos: one edited', itemsOf(listing({ row: scan({}, COUNTS(1)) })), ['*Photos (only 1 edited)']);
check('photos: raw only', itemsOf(listing({ row: scan({}, COUNTS(0, 10)) })), ['*Photos (10 raw, none edited)']);
check('photos: picked for its pieces, in a folder the count doesn\'t know', itemsOf(listing({ row: Object.assign(scan({}, COUNTS(0, 10)), { photo_order: ['a', 'b', 'c'].map(n => 'Photos/Virtual Staging - Edits/' + n + '.jpg') }) })), []);
check('photos: one picked isn\'t enough', itemsOf(listing({ row: Object.assign(scan({}, COUNTS(0, 10)), { photo_order: ['Photos/Virtual Staging - Edits/a.jpg'] }) })), ['*Photos (10 raw, none edited)']);
check('photos: picked from the raw ones is still none edited', itemsOf(listing({ row: Object.assign(scan({}, COUNTS(0, 10)), { photo_order: ['a', 'b', 'c'].map(n => 'Photos/1 Raw/' + n + '.jpg') }) })), ['*Photos (10 raw, none edited)']);
check('photos: none', itemsOf(listing({ row: scan({}, COUNTS(0)) })), ['*Photos (none in the Photos folder)']);
check('photos: three is enough', itemsOf(listing({ row: scan({}, COUNTS(3)) })), []);
check('photos: a scan with no counts goes by the file', [itemsOf(listing({ row: scan({}, {}) })), itemsOf(listing({ row: scan({ photos: [] }, {}) }))], [[], ['*Photos']]);
check('photos: Asana\'s tick never stands in for them', itemsOf(listing({ row: Object.assign(scan({}, COUNTS(0)), { asana: { checklist: list(['Pics/Video/FP', true]) } }) })), ['*Photos (none in the Photos folder)']);
check('floorplan: none, a reference, an archived one', [[], [f('a.pdf', { design: true })], [f('a.pdf', { archived: true })]].map(x => itemsOf(listing({ row: scan({ floorplan: x }) }))), [['*Floorplan'], ['*Floorplan'], ['*Floorplan']]);
check('floorplan: an SVG counts, an Illustrator file does not', [itemsOf(listing({ row: scan({ floorplan: [f('a.svg')] }) })), itemsOf(listing({ row: scan({ floorplan: [f('a.ai')] }) }))], [[], ['*Floorplan']]);
check('showsheet: a Word file is not one; an older PDF beside it is', [itemsOf(listing({ row: scan({ showsheet: [f('details.docx')] }) })),
  itemsOf(listing({ row: scan({ showsheet: [f('details.docx', { modified: '2026-12-20T00:00:00Z' }), f('s.pdf')] }) }))], [['*Showsheet'], []]);
check('showsheet: made here, no file read yet', itemsOf(listing({ row: scan({ showsheet: [] }) }), [{ property_id: 'p1', tool: 'showsheet', built_from: { v: 2 } }]), []);
check('showsheet: only saved here, never made', itemsOf(listing({ row: scan({ showsheet: [] }) }), [{ property_id: 'p1', tool: 'showsheet', built_from: null }]), ['*Showsheet']);
check('ticked in Asana with no file', itemsOf(listing({ row: Object.assign(scan({ showsheet: [] }), { asana: { checklist: list(['Create Show Sheet', true]) } }) })), ['*Showsheet (ticked in Asana, no file in the folder)']);
const CARD = { asana: { checklist: list(['Just Listed Postcard', false]) } };
check('postcard: asked for, open', itemsOf(listing({ row: CARD })), ['*Just Listed postcard']);
check('postcard: no step, or a ticked one', [itemsOf(listing()), itemsOf(listing({ row: { asana: { checklist: list(['Just Listed Postcard', true]) } } }))], [[], []]);
check('postcard: not in Prep, not a rental', [itemsOf(listing({ row: Object.assign({ stage: 'Prep' }, CARD) })), itemsOf(listing({ row: Object.assign({ kind: 'rental' }, CARD) }))], [[], []]);
check('postcard: a Just Sold card is not it', [itemsOf(listing({ row: Object.assign(scan({ postcard: [f('Just Sold.pdf')] }), CARD) })), itemsOf(listing({ row: Object.assign(scan({ postcard: [f('Just Listed.pdf')] }), CARD) }))], [['*Just Listed postcard'], []]);
check('order: photos, floorplan, showsheet, postcard, the first one bold', itemsOf(listing({ row: Object.assign(scan({ floorplan: [], showsheet: [] }, COUNTS(0)), CARD) })),
  ['*Photos (none in the Photos folder)', 'Floorplan', 'Showsheet', 'Just Listed postcard']);

/* a folder nobody could read */
const noScan = { scan: { pieces: {} } };
check('folder: unlinked, moved, not read yet: no piece is called missing', [{ folder_state: 'unlinked' }, { folder_state: 'broken' }, {}].map(x => itemsOf(listing({ row: Object.assign({}, noScan, x) }))),
  [['No Drive folder linked, so its pieces can\'t be checked'], ['Its Drive folder moved, so its pieces can\'t be checked'], ['Its folder hasn\'t been read yet']]);

/* out of date, and being made (the built job carries both) */
const withJob = (row, more) => T.items(row, Object.assign({}, jobsOf([row])[0], more), [], TODAY).map(x => (x.next ? '*' : '') + x.text);
const STALE = { stalePieces: [{ tool: 'showsheet', label: 'Showsheet', words: ['price', 'baths', 'year built', 'maintenance', 'headline'] }] };
check('out of date: three words, then a count', withJob(listing(), STALE), ['*Showsheet (out of date: price, baths, year built and 2 more)']);
check('out of date beside a folder that moved: still said, and bold', withJob(listing({ row: { folder_state: 'broken' } }), STALE), ['Its Drive folder moved, so its pieces can\'t be checked', '*Showsheet (out of date: price, baths, year built and 2 more)']);
const ask = tool => [{ property_id: 'p1', tool, status: 'waiting' }];
check('being made: in place of the missing line, never the next thing', itemsOf(listing({ row: scan({ floorplan: [], showsheet: [] }) }), [], ask('showsheet')), ['*Floorplan', 'Showsheet, being made']);
check('being made: in place of the out of date one', withJob(listing(), Object.assign({ requests: [{ tool: 'showsheet' }, { tool: 'showsheet' }] }, STALE)), ['Showsheet, being made']);
check('being made: said once, missing and out of date together', withJob(listing({ row: scan({ showsheet: [] }) }), Object.assign({ requests: [{ tool: 'showsheet' }] }, STALE)), ['Showsheet, being made']);
check('being made: a piece nothing asked for', itemsOf(listing(), [], ask('brochure')), ['Brochure, being made']);
check('being made: the postcard', itemsOf(listing({ row: CARD }), [], ask('postcard-listed')), ['Just Listed postcard, being made']);

/* under contract */
const deal = (on, done, more) => listing({ row: Object.assign({ stage: 'In contract', milestones: { contractOn: { on } }, asana: { checklist: list(['Discuss Contract Signed Post', done]) } }, more) });
check('contract signed post: signed in the last 30 days', itemsOf(deal('2026-12-12')), ['*Contract signed post (signed Dec 12)']);
check('contract signed post: the thirtieth day, the day after, a date to come, done, no date', [deal('2026-11-21'), deal('2026-11-20'), deal('2026-12-22'), deal('2026-12-12', true), deal(null)].map(x => itemsOf(x).length), [1, 0, 0, 0, 0]);
check('under contract: a missing or old piece is not asked for', [withJob(deal('2026-10-01', false, scan({ showsheet: [] })), STALE), withJob(listing({ row: Object.assign({ stage: 'Accepted offer' }, scan({ showsheet: [] })) }), STALE)], [[], []]);

/* ---------- the facts ---------- */
check('facts: all Elliman\'s own', T.facts(listing(), jobsOf([listing()])[0], TODAY), { state: 'safe', text: 'Facts match Elliman', gone: '' });
check('facts: none for a deal under contract', factsOf(deal('2026-12-12')), null);
const m = (code, values, key) => ({ code, key: key || code, text: 'x', values });
const withMatch = (ls, over) => { const r = listing(over); r.match = { list: ls }; return r; };
check('check: price, beds, baths, type and agents', factsOf(withMatch([m('M3', { asana: 1, de: 2 }), m('M4', { beds: {}, baths: {} }), m('M31', {}), m('M11', {}), m('M16', {})])),
  'check: Check the price, beds, baths, property type, agents');
check('check: sq ft on an apartment is nothing', factsOf(withMatch([m('M4', { sqft: {} })])), 'safe: Facts match Elliman');
check('check: a typed fact the sheet prints, one it does not, and the type', ['maintenance', 'shares', 'propertyType'].map(field => factsOf(withMatch([m('M17', { field }, 'M17:' + field)]))),
  ['check: Check the maintenance', 'safe: Facts match Elliman', 'check: Check the property type']);
check('check: a dismissed line is out', factsOf((() => { const r = withMatch([m('M3', { asana: 1, de: 2 })]); r.match.dismissed = { M3: { values: { asana: 1, de: 2 } } }; return r; })()), 'safe: Facts match Elliman');
check('check: a check that says nothing about a printed fact', factsOf(withMatch([m('M9', {}), m('M26', {})])), 'safe: Facts match Elliman');
check('agents: only suggested; none', [factsOf(listing({ core: { agentIds: [], suggestedAgentIds: ['katie-cook'] } })), factsOf(listing({ core: { agentIds: [] } }))], ['check: Check the agents', 'missing: Missing an agent. Its facts match Elliman']);
check('missing: said with what else is wrong', factsOf(listing({ vals: { baths: null, maintenance: null } })), 'missing: Missing baths, maintenance');
check('missing: 0 beds is a studio', factsOf(listing({ vals: { beds: 0 } })), 'safe: Facts match Elliman');
check('missing: no type, and a type that says nothing', [undefined, 'Residential'].map(propertyType => factsOf(listing({ core: { propertyType } }))), ['missing: Missing property type', 'missing: Missing property type']);
check('costs: a Condop as a co-op, a condo both', [factsOf(listing({ core: { propertyType: 'Cond-op' } })), factsOf(listing({ core: { propertyType: 'Condo' } }))],
  ['safe: Facts match Elliman', 'missing: Missing common charges, taxes']);
const house = (over) => listing(Object.assign({}, over, { vals: Object.assign({ maintenance: null, taxesMonthly: 900, sqft: 1800, lotSize: '0.2 acres', yearBuilt: 1950 }, over && over.vals),
  core: { propertyType: 'Single Family Home' }, row: Object.assign({ market: 'NJ' }, over && over.row) }));
check('a New Jersey house: no HOA is fine, one Elliman lacks is not', [factsOf(house()), factsOf(house({ vals: { commonCharges: 100 }, src: { commonCharges: { Matt: 100 } } }))], ['safe: Facts match Elliman', 'unconfirmed: Not confirmed by Elliman: HOA']);
check('a New York townhouse: no common charges is fine', factsOf(house({ row: { market: 'NYC' } })), 'safe: Facts match Elliman');
check('a house: sq ft in dispute', factsOf((() => { const r = house(); r.match = { list: [m('M4', { sqft: {} })] }; return r; })()), 'check: Check the sq ft');
check('a house: sq ft and lot size only Asana has', factsOf(house({ src: { sqft: { Asana: 1800 }, lotSize: { Asana: '0.2 acres' } } })), 'unconfirmed: Not confirmed by Elliman: sq ft, lot size');

check('unconfirmed: typed over Elliman\'s, with no line on Errors yet', factsOf(listing({ src: { maintenance: { Matt: 2000, DE: 1900 } } })), 'unconfirmed: Not confirmed by Elliman: maintenance');
check('unconfirmed: said once when the check already names it', factsOf((() => { const r = listing({ src: { maintenance: { Matt: 2000, DE: 1900 } } }); r.match = { list: [m('M17', { field: 'maintenance' }, 'M17:maintenance')] }; return r; })()), 'check: Check the maintenance');
check('confirmed: typed by us, the same as Elliman\'s', factsOf(listing({ src: { maintenance: { Matt: '2,000', DE: 2000 } } })), 'safe: Facts match Elliman');
check('unconfirmed: Elliman\'s 0 baths is a blank', factsOf(listing({ src: { baths: { Asana: 2, DE: 0 } } })), 'unconfirmed: Not confirmed by Elliman: baths');
check('half baths: none needs no word from Elliman', factsOf(listing({ vals: { halfBaths: 0 }, src: { halfBaths: { Asana: 0 } } })), 'safe: Facts match Elliman');
check('unconfirmed: no Elliman listing, and checks that never ran', [factsOf(listing({ row: { de_listing_id: null } })), factsOf(listing({ row: { match: null } }))],
  ['unconfirmed: No Elliman listing linked: check the facts before printing', 'unconfirmed: Not checked yet']);
check('more than one thing: all said, the first decides', factsOf((() => { const r = listing({ vals: { baths: null }, row: { de_listing_id: null } }); r.match = { list: [m('M3', { asana: 1, de: 2 })] }; return r; })()),
  'check: Check the price · Missing baths · No Elliman listing linked: check the facts before printing');

const rental = (rent, de, row) => listing({ vals: { price: null, maintenance: null, rent }, src: { rent: { Matt: rent } }, de: { price: de }, row: Object.assign({ kind: 'rental' }, row) });
check('a rental: the same rent as Elliman, another, none typed, none on Elliman', [factsOf(rental(5000, 5000)), factsOf(rental(5000, 5500)), factsOf(rental(null, 5000)), factsOf(rental(5000, null))],
  ['safe: Facts match Elliman', 'check: Check the rent', 'missing: Rent not typed in', 'unconfirmed: Not confirmed by Elliman: rent']);
check('a rental: M3 is about the rent, and no monthly cost is missing', factsOf((() => { const r = rental(5000, 5000); r.match = { list: [m('M3', { asana: 1, de: 2 })] }; return r; })()), 'check: Check the rent');
check('a rental: no rent and no beds', factsOf(Object.assign(rental(null, 5000), { core: Object.assign({}, rental(null, 5000).core, { beds: null, facts: Object.assign({}, rental(null, 5000).core.facts, { beds: undefined }) }) })), 'missing: Rent not typed in · Missing beds');
check('a rental: a leftover monthly cost is not printed, so not compared', factsOf((() => { const r = rental(5000, 5000); r.core.facts.taxesMonthly = { value: 900, source: 'Asana', bySource: { Asana: 900 } }; r.core.taxesMonthly = 900; return r; })()), 'safe: Facts match Elliman');

/* Elliman's word is what it says now, for this listing, and never a value it has dropped */
check('dropped: a price, beds, baths, half baths or sq ft no longer in the feed', ['price', 'beds', 'baths', 'halfBaths'].map(n => factsOf(listing({ de: { [n]: null } }))),
  ['price', 'beds', 'baths', 'half baths'].map(w => 'unconfirmed: Not confirmed by Elliman: ' + w));
check('changed: the feed says another price than the one kept', factsOf(listing({ de: { price: 900000 } })), 'unconfirmed: Not confirmed by Elliman: price');
check('dropped: a monthly cost the public page no longer gives; one it still gives; a page never read', [factsOf(listing({ de: { pageFactsHas: ['yearBuilt'] } })), factsOf(listing({ de: { pageFactsHas: ['maintenance'] } })), factsOf(listing({ de: { pageFactsAt: undefined } }))],
  ['unconfirmed: Not confirmed by Elliman: maintenance', 'safe: Facts match Elliman', 'unconfirmed: Not checked yet']);
check('relinked: the figures are another listing\'s until the next sync; a longer number is another listing too', ['900002', '90000', '9000011'].map(id => factsOf(listing({ row: { de_listing_id: id } }))), Array(3).fill('unconfirmed: Not checked yet'));
check('dropped out of Elliman\'s feed: its page not read for more than ten days', ['2026-12-11', '2026-12-10', '2026-11-23'].map(d => factsOf(listing({ de: { pageFactsAt: d + 'T12:00:00Z' } }))),
  ['safe: Facts match Elliman', 'unconfirmed: Not read from Elliman since Dec 10', 'unconfirmed: Not read from Elliman since Nov 23']);
check('a listing whose Elliman page was never read, a sale and a rental', [listing({ de: { pageFactsAt: null } }), listing({ vals: { price: null, maintenance: null, rent: 5000 }, de: { price: 5000, pageFactsAt: null }, row: { kind: 'rental' } })].map(factsOf), ['unconfirmed: Not checked yet', 'unconfirmed: Not checked yet']);
/* a home Elliman's latest read didn't show */
{
  const seen = (mine, latest) => [{ de_listing_id: listing().de_listing_id, last_seen: mine }, { de_listing_id: 5, last_seen: latest || '2026-12-21T14:00:00Z' }];
  const said = (r, elliman) => { const L = T.lists({ rows: [r], jobs: jobsOf([r]), documents: [], today: TODAY, elliman }), x = L.make.concat(L.none)[0]; return x.facts ? x.facts.state + ': ' + x.facts.text : null; };
  const GONE = 'check: Last on Elliman\'s site Dec 18, so check it\'s still for sale';
  check('gone from Elliman: said instead of "Facts match Elliman", from the first read that missed it', ['2026-12-18T14:00:00Z', '2026-12-21T14:00:00Z'].map(at => said(listing(), seen(at))), [GONE, 'safe: Facts match Elliman']);
  check('gone from Elliman: the days are New York\'s, and another read the same day is not a miss', [said(listing(), seen('2026-12-21T04:30:00Z')), said(listing(), seen('2026-12-21T06:00:00Z'))],
    ['check: Last on Elliman\'s site Dec 20, so check it\'s still for sale', 'safe: Facts match Elliman']);
  check('gone from Elliman: what else is wrong is still said, and never that the rest matches', said(listing({ core: { agentIds: [] } }), seen('2026-12-18T14:00:00Z')), GONE + ' · Missing an agent');
  check('gone from Elliman: a rental is for rent', said(rental(5000, 5000), seen('2026-12-18T14:00:00Z')), GONE.replace('for sale', 'for rent'));
  check('gone from Elliman: last year\'s day has its year', said(listing(), seen('2025-12-18T14:00:00Z')), GONE.replace('Dec 18', 'Dec 18, 2025'));
  check('gone from Elliman: not asked of a home in Prep, one with no Elliman listing, or when nobody could read it', [said(listing({ row: { stage: 'Prep' } }), seen('2026-12-18T14:00:00Z')),
    said(listing({ row: { de_listing_id: null } }), seen('2026-12-18T14:00:00Z')), said(listing(), null), said(listing(), [])],
    ['safe: Facts match Elliman', 'unconfirmed: No Elliman listing linked: check the facts before printing', 'safe: Facts match Elliman', 'safe: Facts match Elliman']);
  check('the page reads two columns of the linked listings, newest first', T.LAST_SHOWN, '/de_listings?select=de_listing_id,last_seen&property_id=not.is.null&order=last_seen.desc');
}
check('a rent of 0 is no rent', factsOf(listing({ vals: { price: null, maintenance: null, rent: 0 }, de: { price: 0 }, row: { kind: 'rental' } })).slice(0, 26), 'missing: Rent not typed in');
/* a home that came back (D166): its fresh folder began Dec 18 */
{
  const back = (pieces, checklist) => listing({ row: { drive_folder: 'x/5A/2026 listing', scan: { scannedAt: READ, pieces: Object.assign({}, PIECES, pieces), health: COUNTS(10), fresh: { since: '2026-12-18T15:00:00Z' } }, asana: { checklist: checklist || [] } } });
  const made = (tool, at) => [{ property_id: 'p1', tool, built_from: { v: 2 }, output: { madeAt: at } }];
  const step = (name, doneOn) => [{ name: 'Marketing', steps: [{ name, done: true, doneOn }] }];
  check('a fresh folder: a showsheet made before it doesn\'t count, one made since does', ['2026-05-01T12:00:00Z', '2026-12-19T12:00:00Z'].map(at => itemsOf(back({ showsheet: [] }), made('showsheet', at)).some(x => /Showsheet/.test(x))), [true, false]);
  check('a fresh folder: an old tick is not said as this listing\'s, a new one is', ['2026-05-01', '2026-12-20'].map(d => itemsOf(back({ showsheet: [] }, step('Create Show Sheet', d)))), [['*Showsheet'], ['*Showsheet (ticked in Asana, no file in the folder)']]);
  check('a fresh folder: the postcard ticked or made before it is still to make; ticked since, it is not', [itemsOf(back({}, step('Just Listed Postcard', '2026-05-01'))), itemsOf(back({}, step('Just Listed Postcard', '2026-05-01')), made('postcard-listed', '2026-05-01T12:00:00Z')).filter(x => /postcard/.test(x)), itemsOf(back({}, step('Just Listed Postcard', '2026-12-20')))],
    [['*Just Listed postcard'], ['*Just Listed postcard'], []]);
  check('a fresh folder: the contract signed post ticked before it is still to make; ticked since, it is not', ['2026-05-01', '2026-12-20'].map(d => itemsOf(Object.assign(back({}, step('Discuss Contract Signed Post', d)), { stage: 'In contract', milestones: { contractOn: '2026-12-19' } }))),
    [['*Contract signed post (signed Dec 19)'], []]);
}
check('never synced', factsOf(listing({ row: { de: null } })), 'unconfirmed: Not checked yet');
check('half baths: none here, one on Elliman', [factsOf(listing({ vals: { halfBaths: 0 }, src: { halfBaths: { Matt: 0, DE: 1 } } })), factsOf(listing({ vals: { halfBaths: null }, de: { halfBaths: 1 } }))], Array(2).fill('unconfirmed: Not confirmed by Elliman: half baths'));
check('a $0 price or cost is a blank; a studio\'s 0 beds is not', [factsOf(listing({ vals: { price: 0 } })), factsOf(listing({ vals: { maintenance: 0 } })), factsOf(listing({ vals: { beds: 0 } }))], ['missing: Missing price', 'missing: Missing maintenance', 'safe: Facts match Elliman']);

/* each compared fact on its own: one Elliman lacks is never safe, one that is empty is said, and each agent check counts */
['price', 'beds', 'baths', 'halfBaths', 'maintenance'].forEach(n => check('compared: ' + n, T.facts(listing({ src: { [n]: { Asana: 3 } } }), jobsOf([listing()])[0], TODAY).state, 'unconfirmed'));
check('compared: year built', factsOf(listing({ vals: { yearBuilt: 1950 }, src: { yearBuilt: { Asana: 1950 } } })), 'unconfirmed: Not confirmed by Elliman: year built');
check('compared: a condo\'s taxes', factsOf(listing({ vals: { commonCharges: 1, taxesMonthly: null }, core: { propertyType: 'Condo' } })), 'missing: Missing taxes');
check('missing: price, beds', [factsOf(listing({ vals: { price: null } })), factsOf(listing({ vals: { beds: null } }))], ['missing: Missing price', 'missing: Missing beds']);
check('missing: a house\'s taxes are still needed', factsOf(house({ vals: { taxesMonthly: null } })), 'missing: Missing taxes');
check('check: M11 alone, M16 alone', ['M11', 'M16'].map(c => factsOf(withMatch([m(c, {})]))), ['check: Check the agents', 'check: Check the agents']);
check('check: a fact named there is not missing as well', [factsOf(withMatch([m('M31', {})], { core: { propertyType: 'Residential' } })), factsOf(withMatch([m('M16', {})], { core: { agentIds: [] } }))], ['check: Check the property type', 'check: Check the agents']);
check('no Elliman listing and no checks: one reason', factsOf(listing({ row: { de_listing_id: null, match: null } })), 'unconfirmed: No Elliman listing linked: check the facts before printing');
check('facts: none for an accepted offer, some in Prep', [factsOf(listing({ row: { stage: 'Accepted offer' } })), factsOf(listing({ row: { stage: 'Prep' } }))], [null, 'safe: Facts match Elliman']);

/* the proof of a piece */
check('a file beats the tick', itemsOf(listing({ row: { asana: { checklist: list(['Create Show Sheet', true]) } } })), []);
check('postcard: made here; asked for twice, one still open', [itemsOf(listing({ row: CARD }), [{ property_id: 'p1', tool: 'postcard-listed', built_from: { v: 2 } }]),
  itemsOf(listing({ row: { asana: { checklist: list(['Just Listed Postcard', true], ['Just Listed Postcard', false]) } } }))], [[], ['*Just Listed postcard']]);
check('a rental needs its showsheet; Prep too, and its folder', [itemsOf(listing({ row: Object.assign({ kind: 'rental' }, scan({ showsheet: [] })) })), itemsOf(listing({ row: Object.assign({ stage: 'Prep' }, scan({ showsheet: [] })) })),
  itemsOf(listing({ row: { stage: 'Prep', folder_state: 'unlinked' } }))], [['*Showsheet'], ['*Showsheet'], ['No Drive folder linked, so its pieces can\'t be checked']]);
check('out of date with no words', withJob(listing(), { stalePieces: [{ tool: 'showsheet', label: 'Showsheet', words: [] }] }), ['*Showsheet (out of date)']);
check('contract signed today', itemsOf(deal(TODAY)), ['*Contract signed post (signed Dec 21)']);
check('odd rows never throw', [{ scan: null }, { asana: null }, { milestones: null }, { match: null }, { de: null }, { asana: { checklist: [{ steps: [{}] }] } }].map(r => { const x = listing({ row: r }); return !!T.lists({ jobs: jobsOf([x]), rows: [x], documents: [], today: TODAY }); }), Array(6).fill(true));

/* ---------- the lists ---------- */
const ms = (stage, key, on) => ({ stage, milestones: on ? { [key]: { on } } : {}, scan: { scannedAt: READ, pieces: {}, health: COUNTS(0) } });
const row = (id, r) => listing({ id, label: id, row: r });
const ROWS = [row('active undated', ms('Live')), row('prep late', ms('Prep', 'estListingOn', '2027-02-01')), row('active old', ms('Live', 'listedOn', '2026-10-01')), row('prep soon', ms('Prep', 'estListingOn', '2027-01-05')),
  row('active new', ms('Live', 'listedOn', '2026-12-01')), row('prep undated', ms('Prep')), row('offer', ms('Accepted offer')), row('contract old', ms('In contract', 'contractOn', '2026-10-01')),
  row('contract new', ms('In contract', 'contractOn', '2026-12-01')), row('b tie', ms('Live', 'listedOn', '2026-12-01')), row('sold', ms('Sold')), row('a pitch', ms('Pitch'))];
ROWS[3].scan.scannedAt = '2026-12-21T10:00:00Z';
const L = T.lists({ jobs: jobsOf(ROWS), rows: ROWS, documents: [], today: TODAY });
const names = x => x.map(y => ROWS.find(r => r.id === y.job.id).label);
check('order: Active newest, then Prep soonest, undated last', names(L.make), ['active new', 'b tie', 'active old', 'active undated', 'prep soon', 'prep late', 'prep undated']);
check('nothing to make: offers, then contracts, newest first; never a sold one or a pitch', names(L.none), ['offer', 'contract new', 'contract old']);
const two = [listing({ id: 'a', row: scan({ showsheet: [] }) }), listing({ id: 'b', row: scan({ showsheet: [] }) })], rec = [{ property_id: 'b', tool: 'showsheet', built_from: { v: 2 } }];
check('a record counts for its own listing only', T.lists({ jobs: jobsOf(two, rec), rows: two, documents: rec, today: TODAY }).make.map(x => x.job.id), ['a']);
check('the newest folder read', L.readOn, '2026-12-21T10:00:00Z');
check('nothing at all', T.lists({ jobs: [], rows: [], documents: [], today: TODAY }), { make: [], none: [], readOn: null });

if (failures.length) { console.log(failures.map(x => '  FAIL ' + x).join('\n')); console.log('\n' + pass + ' passed, ' + failures.length + ' failed'); process.exit(1); }
console.log(pass + ' passed');
