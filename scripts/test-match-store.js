/* ============================================================
   Tests for helper/match-store.js: devRows, the developments M29 (Listed twice) looks at
   (new developments, 2026-12), and a relisting's line at Elliman through both runs (R11b). A fake database; never touches the real one.

   Plain Node:  node scripts/test-match-store.js
   ============================================================ */
'use strict';

const { devRows } = require('../helper/match-store.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

/* ---------- R11b: a relisting's line at Elliman, through both runs ----------
   A made-up database: de_listings holds the stored rows; the Elliman run is run as helper/de/apply.js runs it, the Asana run is storeMatches with no deListings. */
const { storeMatches } = require('../helper/match-store.js');
const DE = require('../helper/de/apply.js');
async function relist() {
  const NOW = '2026-10-20T16:00:00.000Z', day = n => new Date(Date.parse(NOW) - n * 864e5).toISOString();
  const clone = x => JSON.parse(JSON.stringify(x));
  const listing = over => Object.assign({ id: 'p1', slug: 'p1', version: 1, kind: 'sale', stage: 'Prep', de_stage: 'Live', de_listing_id: '900001', market: 'NYC', core: { address: '100 Example St', unit: '4A' }, milestones: {},
    asana: { gid: 'g1', name: '100 Example St - 4A', section: 'In Prep to List', status: 'In Prep to List', stageFromStatus: 'Prep', stageFromSection: 'Prep', statusSince: day(20).slice(0, 10), relistAt: day(20), fields: {}, checklist: [] },
    match: { list: [], dismissed: {} } }, over || {});
  const stored = (seen, over) => Object.assign({ de_listing_id: '900001', feed: 'featured', kind: 'sale', gvc_listed: true, property_id: 'p1', ignored: false, courtesy: null, last_seen: seen, raw: { street: '100 Example St', unit: '4A' } }, over || {});
  const base = (props, de) => {
    const t = { properties: clone(props), de_listings: clone(de), changes: [], sync_runs: [], dev_projects: [], asana_people: [] };
    const db = { t, asked: [], fail: null,
      select: async (n, m, cols) => { db.asked.push([n, cols]); if (db.fail === n) throw new Error('down'); return clone(t[n] || []); },
      insert: async (n, rows) => { const l = [].concat(rows).map((r, i) => Object.assign({ id: n + (t[n].length + i) }, r)); t[n].push(...l); return clone(l); },
      update: async (n, m, patch) => { const r = t[n].find(x => x.id === m.id); Object.assign(r, clone(patch), n === 'properties' ? { version: r.version + 1 } : {}); return [clone(r)]; },
      upsert: async (n, rows) => { rows.forEach(x => { const was = t[n].find(y => y.de_listing_id === x.de_listing_id); if (was) Object.assign(was, clone(x)); else t[n].push(clone(x)); }); } };
    return db;
  };
  const people = { roster: [], initials: {}, people: [] };
  const asanaRun = async db => { await storeMatches(Object.assign({ client: db, rows: await db.select('properties'), now: NOW, runId: 'a' }, people)); };
  const deRow = { id: '900001', feed: 'featured', kind: 'sale', stage: 'Live', status: 'Active', street: '100 Example St', unit: '4A', price: 1000000, address: '100 Example St' };
  const ellimanRun = async (db, rows) => { await DE.applyRun({ client: db, rows, report: { ok: true, totals: {} }, now: new Date(NOW), roster: [], initials: {}, courtesy: async () => ({ gvcListed: false }), log: () => {} }); };
  const m1 = db => (db.t.properties[0].match.list || []).filter(m => m.code === 'M1').map(m => [m.fixAt, m.since]);
  const logged = db => db.t.changes.filter(c => c.source === 'match' && /M1/.test(String(c.old_value) + String(c.new_value))).length;
  const LINE = [['DE', '2026-09-30']];

  { const db = base([listing()], [stored(day(1))]); await asanaRun(db);
    check('relist, the Asana run: Elliman\'s row is asked for its last seen day, and used', [db.asked.filter(x => x[0] === 'de_listings').map(x => /(^|,)last_seen(,|$)/.test(x[1])), m1(db)], [[true], LINE]); }

  /* each case of the plan's table: the same answer from an Elliman run, an Asana run and an Elliman run again, and no new log line after the first */
  for (const [nm, rows, de, want] of [
    ['in the feed today', [deRow], [stored(day(1))], LINE],
    ['gone from the feed, seen 3 days ago', [], [stored(day(3))], LINE],
    ['gone from the feed for 9 days', [], [stored(day(9))], []],
    ['no stored row at all', [], [], []],
    ['a stored row with no last seen', [], [stored(null)], []]
  ]) {
    const db = base([listing()], de), got = [];
    for (const step of [ellimanRun, asanaRun, ellimanRun]) { await step(db, rows); got.push([m1(db), logged(db)]); }
    check('relist, ' + nm + ': the same line in every run and one log line at most', got, Array(3).fill([want, want.length]));
  }
  { const db = base([listing({ de_listing_id: null })], [stored(day(1), { property_id: null })]), got = [];
    for (const step of [asanaRun, asanaRun]) { await step(db); got.push(m1(db)); }
    check('relist, a listing with no Elliman number: no line', got, [[], []]); }

  /* the rows could not be read: what is stored stays, and nothing is made */
  { const db = base([listing()], [stored(day(1))]); await asanaRun(db); const before = JSON.stringify(db.t.properties[0].match), n = db.t.changes.length;
    db.fail = 'de_listings'; await asanaRun(db);
    check('relist, a failed read keeps the stored line and logs nothing', [JSON.stringify(db.t.properties[0].match) === before, db.t.changes.length - n], [true, 0]);
    const none = base([listing()], [stored(day(1))]); none.fail = 'de_listings'; await asanaRun(none);
    check('relist, a failed read makes no line', m1(none), []); }
  for (const [code, table, made] of [['M19', 'de_listings', db => { db.t.de_listings = [stored(day(1), { de_listing_id: '900002', property_id: null })]; }],
    ['M29', 'dev_projects', db => { db.t.dev_projects = [{ id: 'd1', slug: 'made-up', label: '100 Example St', status: 'active', archived_at: null, house_listing_id: null, facts: {}, drive_folder: null }]; }]]) {
    const db = base([listing({ de_listing_id: null, de_stage: null, core: { address: '100 Example St' } })], []), has = () => db.t.properties[0].match.list.filter(m => m.code === code).length;
    made(db); await asanaRun(db); const first = has(), since = JSON.stringify(db.t.properties[0].match), n = db.t.changes.length;
    db.fail = table; await asanaRun(db); const held = [has(), JSON.stringify(db.t.properties[0].match) === since, db.t.changes.length - n];
    db.fail = null; db.t[table] = []; await asanaRun(db);
    check(code + ': a failed read keeps the line and logs nothing; a read that finds nothing clears it', [first, held, has()], [1, [1, true, 0], 0]);
  }
  { const db = base([listing()], [stored(day(1))]);
    await storeMatches(Object.assign({ client: db, rows: await db.select('properties'), now: NOW, runId: 'x', deListings: [stored(day(1))] }, people));
    check('relist, listings given with no last seen map: not known, so no line is made', m1(db), []); }

  /* the old house we bought is known by its Elliman listing: the new one still carrying that link gets its line, and the old one's zip says nothing (401 Brown St) */
  { const link = 'https://www.elliman.com/listing/100-example-st/900777', a = listing().asana;
    const fresh = listing({ place_id: 'pl', de_listing_id: null, de_stage: null, asana: Object.assign({}, a, { fields: { '\u{1F6DC} Elliman Link': link, '\u{1F4CD} Zip': '10001' } }) });
    const old = over => listing(Object.assign({ id: 'p0', slug: 'p0', place_id: 'pl', side: 'buy', stage: 'Sold', de_listing_id: '900777', asana: null, de: { zip: '10002', listingUrl: link } }, over));
    const lines = async (o, code) => { const db = base([fresh, o], []); await asanaRun(db); return db.t.properties[0].match.list.filter(m => m.code === code).map(m => m.key); };
    check('an old purchase here: its link on the new house is said', await lines(old(), 'M7'), ['M7:elliman-other']);
    check('a purchase somewhere else: nothing', await lines(old({ place_id: 'pl2' }), 'M7'), []);
    check('an old purchase\'s zip is no word on this home', await lines(old(), 'M43'), await lines(old({ place_id: 'pl2' }), 'M43')); }

  /* M45: what a check against the sources found, from the first sync to the one after somebody puts it right in Asana, whichever run it is */
  { const EX = '\u{1F5D3}\uFE0F Exclusive Expires', task = v => Object.assign({}, listing().asana, { relistAt: undefined, fields: { [EX]: v } });
    const db = base([listing({ stage: 'Live', asana: task(null) }), listing({ id: 'p2', slug: 'p2', stage: 'Live', de_listing_id: '900003', asana: task(null) })], [stored(day(1))]), got = [];
    db.t.source_findings = [{ property_id: 'p1', field: 'exclusiveExpiresOn', asana_field: EX, had: null, says: 'the signed exclusive in its Drive folder ends 19 May 2027', fix: 'Put that date in Asana' }];
    const m45 = i => (db.t.properties[i].match.list || []).filter(m => m.code === 'M45').length, logs = () => db.t.changes.filter(c => /M45/.test(String(c.old_value) + String(c.new_value))).length;
    await asanaRun(db); got.push([m45(0), m45(1), logs()]);
    await ellimanRun(db, [deRow]); got.push([m45(0), m45(1), logs()]);
    db.fail = 'source_findings'; await asanaRun(db); got.push([m45(0), m45(1), logs()]); db.fail = null;
    db.t.properties[0].asana.fields[EX] = '2027-05-19'; await asanaRun(db); got.push([m45(0), m45(1), logs()]);
    await ellimanRun(db, [deRow]); got.push([m45(0), m45(1), logs()]);
    check('M45: on its own listing only, the same in either run, through a failed read, and gone by itself once Asana is changed', got, [[1, 0, 1], [1, 0, 1], [1, 0, 1], [0, 0, 2], [0, 0, 2]]); }

  /* M44 on a building's unit: relisted at Elliman under a new number, it is seen by the newest of its numbers, whichever run */
  { const unit = over => listing(Object.assign({ stage: 'Live', dev_project_id: 'd1', asana: null, stage_source: 'DE' }, over)), m44 = db => (db.t.properties[0].match.list || []).filter(m => m.code === 'M44').map(m => m.values.lastSeen);
    const fresh = stored(day(0), { de_listing_id: '900009', property_id: null }), again = over => stored(day(0), Object.assign({ de_listing_id: '900002' }, over));
    const rent = again({ kind: 'rental' }), past = again({ feed: 'transactions' });
    const DEVS = [{ id: 'd1', slug: 'sample-tower', label: 'Sample Tower', facts: {} }, { id: 'd2', slug: '10-lot-rd', label: '10 Lot Rd', facts: { homes: 2 } }, { id: 'd3', slug: 'old-tower', label: 'Old Tower', status: 'finished', facts: {} }];
    const each = async (p, de) => { const a = base([p], de), e = base([p], de); a.t.dev_projects = clone(DEVS); e.t.dev_projects = clone(DEVS); await asanaRun(a); await ellimanRun(e, [Object.assign({}, deRow, { id: '900009', unit: '9Z', address: '9 Other St', street: '9 Other St' })]); return [m44(a), m44(e)]; };
    check('M44, a unit gone 10 days: said, in either run', await each(unit(), [stored(day(10)), fresh]), [['2026-10-10'], ['2026-10-10']]);
    check('M44, a unit relisted under a new number and shown today: nothing', await each(unit(), [stored(day(10)), again(), fresh]), [[], []]);
    check('M44, a unit whose newer number went too: its newest day', await each(unit(), [stored(day(20)), again({ last_seen: day(6) }), fresh]), [['2026-10-14'], ['2026-10-14']]);
    check('M44, the sale gone and only a rental of that unit shown: the sale is still said to be gone', await each(unit(), [stored(day(10)), rent, fresh]), [['2026-10-10'], ['2026-10-10']]);
    check('M44, a past deal\'s row read today is no sign of it', await each(unit({ stage: 'In contract' }), [stored(day(10)), past, fresh]), [['2026-10-10'], ['2026-10-10']]);
    check('M44, a listing, and a house development\'s home, keep to their own number', [(await each(unit({ dev_project_id: null }), [stored(day(10)), again(), fresh]))[0], (await each(unit({ dev_project_id: 'd2' }), [stored(day(10)), again(), fresh]))[0]], [['2026-10-10'], ['2026-10-10']]);
    const kept = { match: { list: [{ code: 'M44', key: 'M44', text: 'x', values: { lastSeen: '2026-10-10' }, since: '2026-10-10', fixAt: 'DE', who: [] }], dismissed: {} } };
    const old = async id => { const db = base([unit(Object.assign({ dev_project_id: id }, kept))], [stored(day(10)), stored(day(4), { de_listing_id: '900009', property_id: null })]); db.t.dev_projects = clone(DEVS); await asanaRun(db); return m44(db); };
    check('M44, Elliman not read for four days: a unit keeps its line; a house development\'s home and a listing clear as before', [await old('d1'), await old('d2'), await old(null)], [['2026-10-10'], [], []]);
    check('M44, a finished building\'s unit is still a unit, in either run', [await each(unit({ dev_project_id: 'd3' }), [stored(day(10)), again(), fresh]), await old('d3')], [[[], []], ['2026-10-10']]);
    const blind = async over => { const db = base([unit(over)], [stored(day(10)), again(), fresh]); db.fail = 'dev_projects'; await asanaRun(db); return m44(db); };
    check('M44, the developments not read: an Elliman-only unit still goes by its newest number', [await blind(), await blind({ dev_project_id: null })], [[], ['2026-10-10']]); }

  /* M19 (the same home twice at Elliman) works from deListings alone, as before */
  { const twin = stored(day(1), { de_listing_id: '900002', property_id: null }), db = base([listing({ stage: 'Live', kind: 'rental', asana: Object.assign(listing().asana, { relistAt: undefined }) })], [stored(day(1)), twin]);
    await asanaRun(db); const a = db.t.properties[0].match.list.filter(m => m.code === 'M19').length;
    db.fail = 'de_listings'; await asanaRun(db); const b = db.t.properties[0].match.list.filter(m => m.code === 'M19').length;
    check('relist, M19: found from the stored rows, and kept when they can\'t be read', [a, b], [1, 1]); }
}

(async () => {
  const asked = [];
  const ROWS = [{ id: 'a', status: 'active' }, { id: 'b', status: 'dormant' }, { id: 'c', status: 'finished' }, { id: 'd' }];
  const db = { select: async (t, m, cols) => { asked.push([t, cols]); return ROWS; } };
  const got = await devRows(db);
  check('devRows: reads status with the columns M29 needs', asked, [['dev_projects', 'id,slug,label,status,archived_at,house_listing_id,facts,drive_folder']]);
  check('devRows: live developments only (a row before 0036 has no status and counts as active)', got.map(r => r.id), ['a', 'd']);
  check('devRows: a failed read leaves M29 out, never the run', await devRows({ select: async () => { throw new Error('down'); } }), []);
  await relist();
  console.log(pass + ' passed' + (failures.length ? ', ' + failures.length + ' failed' : ''));
  failures.forEach(f => console.log('\n  FAIL ' + f));
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
