/* ============================================================
   Tests for the deal file import (helper/deals/import.js) against a made-up Google and a made-up database:
   nothing here touches the network. Every person, firm, address and number is made up.

   Plain Node:  node scripts/test-deals-import.js
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path'), os = require('os');
const I = require('../helper/deals/import.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

/* a made-up deal sheet: who is on it changes with the arguments */
const sheet = (street, apt, buyer, price) => [
  ['ADDRESS:', street, 'Apt.:', apt],
  ['Seller(s):', 'Pat Example'],
  ['Social Security #:', '123-45-6789'],
  ["Seller's Attorney:", 'Alex Sample', 'Office:', '212.555.0101'],
  ['Purchaser(s):', buyer],
  ['Property Name:', 'Example Owners Corp.'],
  ['Shares:', 350],
  ['Sales Price:', price],
  ["Seller's Agents:", 'Jamie Lister', 'JC Cell:', '212.555.0106'],
  ["Buyer's Agents:", 'Casey Other', 'Cell:', '917.555.0107'],
  ['COMMENTS:', 'call the buyer, SSN on file']
];

function fakeSheets(files, o) {
  o = o || {};
  const log = [];
  return { log,
    tabs: async id => { log.push('tabs ' + id); if (!files[id]) throw new Error('no such file, called Secret Tower'); return { title: 'x', tabs: Object.keys(files[id]) }; },
    grid: async (id, tab) => {
      log.push('grid ' + id);
      if (o.onGrid) o.onGrid(tab);
      if (o.failOnce && o.failOnce[tab]) { o.failOnce[tab]--; throw new Error('quota'); }
      if (o.failAlways && o.failAlways.includes(tab)) throw new Error('quota for ' + tab);
      return files[id][tab];
    } };
}

function fakeDb(o) {
  o = o || {};
  const t = { deal_records: [], deal_parties: [], places: o.places || [], buildings: o.buildings || [] };
  let next = 1;
  const writes = [];
  const match = m => r => Object.keys(m).every(k => r[k] === m[k]);
  // the database as the helper's account meets it (migration 0040): a corrected record and its people are closed to it.
  // A closed update changes no row and raises nothing; a refused save is an error that quotes the row.
  const taken = r => t.deal_records.some(x => x.id !== r.id && x.source === r.source && x.source_tab === r.source_tab);   // unique (source, source_tab)
  return { t, writes,
    // save_deal_record (0066), all or nothing; o.midway runs once it has begun, o.noAnswer: it is saved and the answer is lost
    rpc: async (fn, a) => {
      if (fn !== 'save_deal_record') throw new Error('no such function: ' + fn);
      writes.push('save');
      const r = a.p_record, row = t.deal_records.find(x => x.id === a.p_id);
      if (a.p_id ? !(row && row.version === a.p_version && !row.fell_at && !row.corrected_at && row.source === r.source && row.source_tab === r.source_tab) : taken(r)) throw new Error('conflict: ' + JSON.stringify(r));
      if (o.refusePeople && a.p_people.some(p => o.refusePeople(p))) throw new Error('row refused: ' + JSON.stringify(a.p_people));
      const to = row || { id: 'id' + next++, version: 1, corrected_at: null };
      if (!row) t.deal_records.push(to);
      Object.assign(to, r, { gone_at: null, version: to.version + 1 });
      t.deal_parties = t.deal_parties.filter(p => p.deal_id !== to.id).concat(a.p_people.map(p => Object.assign({ deal_id: to.id }, p)));
      if (o.noAnswer && o.noAnswer()) throw new Error('timeout while writing ' + JSON.stringify(r));
      return to.id;
    },
    select: async table => {
      if (o.missing && /^deal_/.test(table)) { const e = new Error('not found'); e.status = 404; throw e; }
      return t[table].map(r => Object.assign({}, r));
    },
    update: async (table, m, patch, opt) => {
      writes.push('update ' + table);
      if (table === 'deal_records' && patch.source_tab && t.deal_records.some(x => x.id !== m.id && x.source_tab === patch.source_tab)) throw new Error('duplicate key value violates unique constraint');
      const hit = t[table].filter(match(m)).filter(r => !opt || opt.version === undefined || r.version === opt.version).filter(r => table !== 'deal_records' || !r.corrected_at);
      if (!hit.length) { const e = new Error('conflict'); e.name = 'ConflictError'; throw e; }
      hit.forEach(r => { Object.assign(r, patch); r.version = (r.version || 1) + 1; });
      return hit;
    }
  };
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deals-import-'));
const NOW = Date.parse('2027-01-05T12:00:00Z');
function backup(name, minutesAgo, tables) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ takenAt: new Date(NOW - minutesAgo * 60000).toISOString(), tables }));
}
const base = extra => Object.assign({ ids: { 'nyc-progress': 'P', 'nyc-closed': 'C' }, exportsDir: tmp, now: () => NOW, sleep: async () => {} }, extra);
const FILES = () => ({
  P: { 'One': sheet('100 Example Street', '4A', 'Jo Buyer', 1000000), 'Blank': [], 'Notes': [['Things to do'], ['call the printer']] },
  C: { 'Two': sheet('200 Sample Avenue', '2B', 'Lee Buyer', 2000000), 'Three': sheet('300 Made Up Road', '9', 'Sam Buyer', 3000000) }
});

(async () => {
  /* ---------- the backup check ---------- */
  check('backup: none in the folder', I.freshBackup(tmp, NOW), false);
  backup('supabase-backup-old', 90, { deal_records: 0, deal_parties: 0 });
  check('backup: one from 90 minutes ago does not count', I.freshBackup(tmp, NOW), false);
  backup('supabase-backup-before-tables', 5, { places: 10 });
  check('backup: one taken before the tables existed does not count', I.freshBackup(tmp, NOW), false);
  backup('supabase-nightly-x', 5, { deal_records: 0, deal_parties: 0 });
  check('backup: a nightly one does not count', I.freshBackup(tmp, NOW), false);
  backup('supabase-backup-future', -30, { deal_records: 0, deal_parties: 0 });
  check('backup: one dated in the future does not count', I.freshBackup(tmp, NOW), false);

  /* ---------- a deal that fell through: its record is never changed (0065) ---------- */
  {
    const NAMES = [['Wei Chen', 'Amy Chen'], ['Paul Kim', 'Paula Kim'], ['John A. Smith', 'John B. Smith'], ['Mr. Lee', 'Mrs. Lee'], ['Pat Roe Revocable Trust', 'Lou Doe Revocable Trust'], ['Alpha Holdings LLC', 'Zeta Holdings LLC'], ['PHD 200 Example LLC', 'MS 200 Example LLC'], ['Doe, Jane', 'Roe, Jane'],
      ['Pat Roe Sr.', 'Pat Roe Jr.'], ['Pat Roe and Lou Roe', 'Pat Roe and Sam Doe'], ['Pat Roe', 'Pat Roe LLC'], ['Kim Buyer', 'Kimberly Buyer'], ['', 'Kim New'], ['Jo Buyer', 'TBD']];   // [old buyer, new buyer]: any difference at all
    const FELL = '2026-12-02T03:00:00Z';   // 1 December in New York
    const start = async (buyer, o) => {
      backup('supabase-backup-fell', 5, { deal_records: 0, deal_parties: 0 });
      const files = { P: { One: sheet('1 Example St', '1', buyer, 1000000).concat([['Signed Contract:', '11/3/2026']]) }, C: {} }, db = fakeDb(o);
      const go = x => I.run(base(Object.assign({ sheets: fakeSheets(files), db, apply: true }, x)));
      await go(); Object.assign(db.t.deal_records[0], { fell_at: FELL, fell_from: 'p1' });
      const who = id => db.t.deal_parties.filter(p => p.deal_id === id && p.role === 'purchaser').map(p => p.name);
      return { db, files, go, tab: files.P.One, first: db.t.deal_records[0], recs: () => db.t.deal_records.map(r => [r.source_tab, !!r.fell_at, !!r.gone_at, r.contract_date, r.sale_price, who(r.id)]) };
    };
    const AT = { buyer: 4, price: 7, signed: 11 }, OLD = 'One (fell through 1 Dec 2026)';
    check('the made-up sheet has its rows where this test writes them', await start('Jo Buyer').then(s => [s.tab[AT.buyer][0], s.tab[AT.price][0], s.tab[AT.signed][0]]), ['Purchaser(s):', 'Sales Price:', 'Signed Contract:']);

    for (const [a, b] of NAMES) {
      const s = await start(a), was = JSON.stringify(s.recs()[0].slice(3));
      s.tab[AT.buyer][1] = b; s.tab[AT.price][1] = 2000000; const n = await s.go(), one = [n.setAside, s.recs().length, JSON.stringify(s.recs()[0].slice(3)) === was];
      s.tab[AT.signed][1] = '12/20/2026'; await s.go(); const r = s.recs();
      check('"' + a + '" then "' + b + '": the first record keeps every fact and its mark, before the new contract and after', [one, r.length, r[0].slice(0, 3), JSON.stringify(r[0].slice(3)) === was, r[1]], [[1, 2, true], 2, [OLD, true, true], true, ['One', false, false, '2026-12-20', 2000000, [b]]]);
    }
    for (const who of ['Jo Buyer', 'TBD']) {   // the very same words: another "TBD", or the same buyer back on
      const s = await start(who); s.tab[AT.signed][1] = '12/20/2026'; s.tab[AT.price][1] = 2000000; const n = await s.go();
      check('the same words with a contract signed after the fall, "' + who + '": a new record, and the first is whole', [n.setAside, s.recs()], [1, [[OLD, true, true, '2026-11-03', 1000000, [who]], ['One', false, false, '2026-12-20', 2000000, [who]]]]);
    }

    let s = await start('Jo Buyer'), n;
    s.tab[AT.price][1] = 5; n = await s.go(); s.tab[AT.signed][1] = '12/1/2026'; const same = await s.go();
    check('the price edited, or a contract dated the day it fell: nothing of the record changes', [n.kept, same.kept, s.recs()], [1, 1, [['One', true, false, '2026-11-03', 1000000, ['Jo Buyer']]]]);
    s.tab[AT.buyer][1] = ''; n = await s.go(); check('the buyer wiped: still nothing', [n.kept, s.recs().length, s.recs()[0][5]], [1, 1, ['Jo Buyer']]);
    s.tab[AT.buyer][1] = 'Kim Newbuyer'; const before = JSON.stringify(s.db.t); n = await s.go({ apply: false });
    check('the dry run counts the new buyer and writes nothing', [n.setAside, n.fresh, JSON.stringify(s.db.t) === before], [1, 1, true]);
    n = await s.go(); n = await s.go(); check('set aside once; the next run changes nothing', [n.unchanged, n.gone, n.setAside, s.recs().length], [1, 0, 0, 2]);

    // the same tab again, the same day: a title of its own, and the third buyer gets a record
    Object.assign(s.db.t.deal_records[1], { fell_at: FELL }); s.tab[AT.buyer][1] = 'Lou Third'; n = await s.go();
    check('fell through twice in a day: both are kept, and the third buyer is in', [n.failed, s.recs().map(r => [r[0], r[1], r[5][0]])], [[], [[OLD, true, 'Jo Buyer'], [OLD + ' #2', true, 'Kim Newbuyer'], ['One', false, 'Lou Third']]]);

    // a stop at any write, then another run: the fallen deal is whole, and the new buyer is in one record
    for (const stop of [1, 2]) for (const landed of [false, true]) for (const next of ['Kim Newbuyer', 'Lou Third']) {
      s = await start('Jo Buyer'); s.tab[AT.buyer][1] = 'Kim Newbuyer'; const real = {}; let k = 0;
      for (const f of ['update', 'rpc']) { real[f] = s.db[f]; s.db[f] = async (...a) => { const hit = ++k === stop, r = !hit || landed ? await real[f](...a) : null; if (hit) throw new Error('down'); return r; }; }
      n = await s.go(); const failed = n.failed.length; Object.assign(s.db, real); s.tab[AT.buyer][1] = next; await s.go();
      check('stopped at write ' + stop + (landed ? ', which had landed' : '') + ', then run again with ' + next + ' in the tab: nothing of the fallen deal is lost', [failed, s.recs()], [1, [[OLD, true, true, '2026-11-03', 1000000, ['Jo Buyer']], ['One', false, false, '2026-11-03', 1000000, [next]]]]);
    }
    // the listing falls through while the tab, already holding the next buyer, is being read: refused whole, and the next run sets it aside
    s = await start('Jo Buyer'); Object.assign(s.first, { fell_at: null, fell_from: null }); s.tab[AT.buyer][1] = 'Kim Newbuyer';
    n = await s.go({ sheets: fakeSheets(s.files, { onGrid: () => Object.assign(s.first, { fell_at: FELL, version: s.first.version + 1 }) }) }); const mid = [n.failed, s.recs()]; await s.go();
    check('marked between the read and the write: nothing is written, then it is set aside', [mid, s.recs().map(r => [r[0], r[1], r[5][0]])], [[['nyc-progress #1'], [['One', true, false, '2026-11-03', 1000000, ['Jo Buyer']]]], [[OLD, true, 'Jo Buyer'], ['One', false, 'Kim Newbuyer']]]);
    // its tab leaves the file and comes back
    s = await start('Jo Buyer'); const tab = s.files.P.One; delete s.files.P.One; s.files.P.Other = sheet('9 Example St', '9', 'Al Other', 1); await s.go(); const away = s.recs()[0].slice(0, 3); s.files.P.One = tab; n = await s.go();
    check('a tab that left the file and came back: in the file again, still marked, nothing else changed', [away, n.kept, s.recs()[0]], [['One', true, true], 1, ['One', true, false, '2026-11-03', 1000000, ['Jo Buyer']]]);
    // the mark was taken off again (0069): another buyer in the tab sets the record aside with its first day; anything else goes on in one record
    const off = async (edit, o) => { const x = await start('Jo Buyer'); Object.assign(x.first, { fell_at: null, fell_from: null, fell_before: FELL }); edit(x.tab); if (o) o(x); x.n = await x.go(); return x; };
    s = await off(t => { t[AT.buyer][1] = 'Kim Newbuyer'; t[AT.price][1] = 2000000; });
    check('mark taken off, then another buyer: marked again, set aside whole, and the tab starts a new record', [s.n.setAside, s.n.failed, s.recs(), s.first.fell_at, s.first.fell_before], [1, [], [[OLD, true, true, '2026-11-03', 1000000, ['Jo Buyer']], ['One', false, false, '2026-11-03', 2000000, ['Kim Newbuyer']]], FELL, null]);
    s = await off(t => { t[AT.price][1] = 2000000; t[AT.signed][1] = '12/20/2026'; });
    check('mark taken off, the same buyer signs at a new price: the one record goes on', [s.n.setAside, s.n.changed, s.recs()], [0, 1, [['One', false, false, '2026-12-20', 2000000, ['Jo Buyer']]]]);
    s.tab[AT.buyer][1] = 'Kim Newbuyer'; await s.go(); check('...and another buyer later still sets it aside', s.recs().map(r => [r[0], r[1], r[5][0]]), [[OLD, true, 'Jo Buyer'], ['One', false, 'Kim Newbuyer']]);
    s = await off(t => { t[AT.buyer][1] = ''; t[AT.price][1] = 2000000; });
    check('mark taken off, then the buyer is wiped: nothing is written', [s.n.kept, s.n.changed, s.recs()], [1, 0, [['One', false, false, '2026-11-03', 1000000, ['Jo Buyer']]]]);
    s.tab[AT.buyer][1] = 'Kim Newbuyer'; await s.go(); check('...and the next buyer sets the old record aside whole', s.recs().map(r => [r[0], r[1], r[4], r[5][0]]), [[OLD, true, 1000000, 'Jo Buyer'], ['One', false, 2000000, 'Kim Newbuyer']]);
    s = await off(() => {}); check('mark taken off, the tab as it was: nothing is written', [s.n.unchanged, s.recs().length, s.first.version], [1, 1, 2]);
    s = await start('Jo Buyer'); s.first.fell_at = null; s.tab[AT.buyer][1] = 'Kim Newbuyer'; await s.go(); check('never marked: a name put right is written in place, as ever', s.recs().map(r => [r[0], r[5][0]]), [['One', 'Kim Newbuyer']]);
    // its people can't be read: nothing is written
    s = await start('Jo Buyer'); s.tab[AT.buyer][1] = 'Kim Newbuyer'; const sel = s.db.select; s.db.select = async (t, ...a) => { if (t === 'deal_parties') throw new Error('down'); return sel(t, ...a); };
    n = await s.go(); s.db.select = sel; check('its people can\'t be read: that tab waits for the next run', [n.failed, s.recs()], [['nyc-progress #1'], [['One', true, false, '2026-11-03', 1000000, ['Jo Buyer']]]]);
    fs.rmSync(path.join(tmp, 'supabase-backup-fell'), { recursive: true });
  }

  /* ---------- the dry run writes nothing ---------- */
  {
    const db = fakeDb(), sheets = fakeSheets(FILES());
    const n = await I.run(base({ sheets, db }));
    check('dry run: nothing is written', db.writes, []);
    check('dry run: the counts', [n.files, n.tabs, n.requests, n.empty, n.notSheets, n.parsed, n.fresh, n.changed, n.unchanged, n.people], [2, 5, 7, 1, 1, 3, 3, 0, 0, 15]);
    check('dry run: the side comes from the team\'s initials', n.sides, { list: 3, buy: 0, both: 0, unknown: 0 });
    check('dry run: the Social Security line and the comments are counted as left out', [n.labelsDropped >= 6, n.valuesDropped], [true, 0]);
    const out = I.report(n).join('\n');
    check('dry run: the report holds no name, address, price or tab title', /Example|Buyer|Sample|Lister|Made Up|1000000|One|Two|Three|123-45/.test(out), false);
    check('dry run: the report says nothing was written', /dry run, nothing written/.test(out), true);
    check('dry run: the counts themselves (what --apply saves) hold no name, address, price or tab title either', /Example|Buyer|Sample|Lister|Made Up|1000000|One|Two|Three|123-45/.test(JSON.stringify(n)), false);
  }
  {
    const db = fakeDb({ missing: true });
    const n = await I.run(base({ sheets: fakeSheets(FILES()), db }));
    check('dry run before the migration: says the tables are not there, counts every record as new', [n.tablesExist, n.fresh], [false, 3]);
    let said = '';
    try { await I.run(base({ sheets: fakeSheets(FILES()), db, apply: true })); } catch (e) { said = e.message; }
    check('apply before the migration: refused', /apply the migration first/.test(said), true);
  }

  /* ---------- apply needs a fresh backup ---------- */
  {
    const db = fakeDb();
    let said = '';
    try { await I.run(base({ sheets: fakeSheets(FILES()), db, apply: true })); } catch (e) { said = e.message; }
    check('apply with no fresh backup: refused, nothing written', [/No backup from the last hour/.test(said), db.writes], [true, []]);
  }
  backup('supabase-backup-2027-01-05-1150-before-deals', 10, { deal_records: 0, deal_parties: 0 });
  check('backup: ten minutes old, holding both tables with no rows, counts', I.freshBackup(tmp, NOW), true);

  /* ---------- apply, then a second run, then changes ---------- */
  {
    const db = fakeDb({ places: [], buildings: [] }), files = FILES();
    const n = await I.run(base({ sheets: fakeSheets(files), db, apply: true }));
    check('apply: three records and their people', [n.written, db.t.deal_records.length, db.t.deal_parties.length, n.failed], [{ records: 3, people: 15 }, 3, 15, []]);
    check('apply: every record carries its hash, its file and its tab', db.t.deal_records.map(r => [r.source, r.source_tab, /^[0-9a-f]{64}$/.test(r.source_hash)]),
      [['nyc-progress', 'One', true], ['nyc-closed', 'Two', true], ['nyc-closed', 'Three', true]]);
    check('apply: each record is one write, its people and its hash with it', db.writes, ['save', 'save', 'save']);
    check('apply: a new record ends at version 2', db.t.deal_records.map(r => r.version), [2, 2, 2]);
    const all = JSON.stringify(db.t);
    check('apply: no Social Security number, comment or dropped block reached the database', /123-45-6789|SSN|call the buyer/i.test(all), false);
    check('apply: the columns a record has', Object.keys(db.t.deal_records[0]).sort(), ['address', 'building_id', 'closing_date', 'contract_date', 'corrected_at', 'gone_at', 'id', 'kind', 'market',
      'place_id', 'property_name', 'sale_price', 'shares', 'side', 'source', 'source_hash', 'source_tab', 'terms', 'unit', 'version']);
    check('apply: the team\'s own agent is marked ours, the other side\'s is not', db.t.deal_parties.filter(p => /agent/.test(p.role) && p.deal_id === db.t.deal_records[0].id).map(p => [p.role, p.ours]), [['seller_agent', true], ['buyer_agent', false]]);

    db.writes.length = 0;
    const again = await I.run(base({ sheets: fakeSheets(files), db, apply: true }));
    check('a second run over the same files writes nothing', [again.unchanged, again.fresh, again.changed, db.writes], [3, 0, 0, []]);

    // one tab changes, one is corrected by the owner and then changes, one leaves its file
    files.P.One = sheet('100 Example Street', '4A', 'Jo Buyer', 1100000);
    files.C.Two = sheet('200 Sample Avenue', '2B', 'Someone Else', 2000000);
    db.t.deal_records.find(r => r.source_tab === 'Two').corrected_at = '2027-01-04T00:00:00Z';
    delete files.C.Three;
    const twoPeople = JSON.stringify(db.t.deal_parties.filter(p => p.deal_id === db.t.deal_records.find(r => r.source_tab === 'Two').id));
    const third = await I.run(base({ sheets: fakeSheets(files), db, apply: true }));
    check('a changed tab is written again, a corrected one is held back, a missing one is marked gone', [third.changed, third.heldBack, third.gone, third.unchanged, third.fresh], [1, 1, 1, 0, 0]);
    check('a changed record is one write; the missing tab\'s mark is the other', db.writes, ['save', 'update deal_records']);
    check('the changed record has the new price and the same number of people', [db.t.deal_records.find(r => r.source_tab === 'One').sale_price, db.t.deal_parties.filter(p => p.deal_id === db.t.deal_records.find(r => r.source_tab === 'One').id).length], [1100000, 5]);
    check('the corrected record and its people are untouched', JSON.stringify(db.t.deal_parties.filter(p => p.deal_id === db.t.deal_records.find(r => r.source_tab === 'Two').id)) === twoPeople, true);
    const gone = db.t.deal_records.find(r => r.source_tab === 'Three');
    check('the missing tab\'s record is still there, with its people, marked gone', [!!gone.gone_at, db.t.deal_parties.filter(p => p.deal_id === gone.id).length, db.t.deal_records.length], [true, 5, 3]);

    // the tab comes back: the record is written again and no longer gone
    files.C.Three = sheet('300 Made Up Road', '9', 'Sam Buyer', 3000000);
    const fourth = await I.run(base({ sheets: fakeSheets(files), db, apply: true }));
    check('a tab that comes back is written again and no longer gone', [fourth.changed, db.t.deal_records.find(r => r.source_tab === 'Three').gone_at], [1, null]);
  }

  /* ---------- a run that stops halfway is done again ---------- */
  {
    const db = fakeDb({ refusePeople: r => r.role === 'purchaser' && r.name === 'Lee Buyer' });
    const n = await I.run(base({ sheets: fakeSheets(FILES()), db, apply: true }));
    check('a refused write is counted by its place, never by its text', n.failed, ['nyc-closed #1']);
    check('nothing of the refused record is there', [db.t.deal_records.map(r => r.source_tab), db.t.deal_parties.length], [['One', 'Three'], 10]);
    check('the report of a failed run still holds no name', /Lee|Buyer|refused: \{/.test(I.report(n).join('\n')), false);
    const db2 = fakeDb(); db2.t.deal_records = db.t.deal_records; db2.t.deal_parties = db.t.deal_parties;
    const again = await I.run(base({ sheets: fakeSheets(FILES()), db: db2, apply: true }));
    check('the next run finishes it', [again.fresh, again.unchanged, again.failed, db2.t.deal_records.every(r => r.source_hash)], [1, 2, [], true]);
  }

  {
    // saved, and the answer lost
    let once = 1;
    const db = fakeDb({ noAnswer: () => once-- > 0 });
    const n = await I.run(base({ sheets: fakeSheets(FILES()), db, apply: true })), was = JSON.stringify(db.t);
    check('a save with no answer is counted as failed', n.failed, ['nyc-progress #1']);
    check('its error text (which quotes the row) is in neither the report nor the counts', /timeout|Example|1000000/.test(I.report(n).join('\n') + JSON.stringify(n)), false);
    const again = await I.run(base({ sheets: fakeSheets(FILES()), db, apply: true }));
    check('the next run finds it whole and leaves it', [again.unchanged, again.failed, JSON.stringify(db.t) === was], [3, [], true]);
  }
  {
    const db = fakeDb(), files = FILES();
    await I.run(base({ sheets: fakeSheets(files), db, apply: true })); const was = JSON.stringify(db.t);
    files.P.One = sheet('100 Example Street', '4A', 'Jo Newbuyer', 1000000); const save = db.rpc; db.rpc = async () => { throw new Error('refused'); };
    const n = await I.run(base({ sheets: fakeSheets(files), db, apply: true })); const same = JSON.stringify(db.t) === was; db.rpc = save;
    const again = await I.run(base({ sheets: fakeSheets(files), db, apply: true }));
    check('a changed record whose save is refused is as it was, and the next run does it', [n.failed, same, again.changed, again.failed], [['nyc-progress #1'], true, 1, []]);
  }
  {
    // the owner corrects a record after the import has read the database and before it writes
    const db = fakeDb(), files = FILES();
    await I.run(base({ sheets: fakeSheets(files), db, apply: true }));
    files.C.Two = sheet('200 Sample Avenue', '2B', 'Someone Else', 2000000);
    const two = db.t.deal_records.find(r => r.source_tab === 'Two');
    const before = JSON.stringify([two.sale_price, two.source_hash, db.t.deal_parties.filter(p => p.deal_id === two.id)]);
    const n = await I.run(base({ sheets: fakeSheets(files, { onGrid: tab => { if (tab === 'Two') two.corrected_at = '2027-01-05T11:59:00Z'; } }), db, apply: true }));
    check('a record corrected between the read and the write: counted as failed, and nothing of it or its people changed', [n.failed, JSON.stringify([two.sale_price, two.source_hash, db.t.deal_parties.filter(p => p.deal_id === two.id)]) === before], [['nyc-closed #1'], true]);
    delete files.C.Three;
    const three = db.t.deal_records.find(r => r.source_tab === 'Three');
    const m = await I.run(base({ sheets: fakeSheets(files, { onGrid: () => { three.corrected_at = '2027-01-05T11:59:00Z'; } }), db, apply: true }));
    check('a record corrected just before it would be marked gone is not marked', [m.failed, three.gone_at], [['nyc-closed (a record whose tab is gone)'], null]);
  }
  {
    // marked gone, then corrected by the owner, then its tab comes back: left as he has it
    const db = fakeDb(), files = FILES();
    await I.run(base({ sheets: fakeSheets(files), db, apply: true }));
    const kept = files.C.Three; delete files.C.Three;
    await I.run(base({ sheets: fakeSheets(files), db, apply: true }));
    const three = db.t.deal_records.find(r => r.source_tab === 'Three');
    three.corrected_at = '2027-01-05T11:00:00Z'; files.C.Three = kept;
    const n = await I.run(base({ sheets: fakeSheets(files), db, apply: true }));
    check('a corrected record stays as the owner has it, its gone mark included, when its tab comes back', [n.heldBack, !!three.gone_at], [1, true]);
  }
  {
    // the database cannot be read at all: one fixed sentence, never the error's own words
    const db = fakeDb(); db.select = async () => { throw new Error('The helper account could not sign in (secret words from the server)'); };
    let e = null; try { await I.run(base({ sheets: fakeSheets(FILES()), db })); } catch (x) { e = x; }
    check('a database that cannot be read: a fixed sentence marked as safe to print', [e && e.message, e && e.plain], ['The database could not be read.', true]);
  }

  /* ---------- reading: retries, caps, pacing ---------- */
  {
    const sheets = fakeSheets(FILES(), { failOnce: { One: 2 }, failAlways: ['Two'] });
    const n = await I.run(base({ sheets, db: fakeDb() }));
    check('a tab is tried three times; one that never reads is named by its place', [n.parsed, n.unread, n.requests], [2, ['nyc-closed #1'], 11]);
    check('the report names the unread tab by place only', /nyc-closed #1/.test(I.report(n).join('\n')) && !/quota|Two/.test(I.report(n).join('\n')), true);
  }
  {
    const n = await I.run(base({ sheets: fakeSheets(FILES()), db: fakeDb(), caps: { requests: 3 } }));
    check('the request cap stops the run and says so', [n.requests, /stopped at 3 requests/.test(n.stopped), n.gone], [3, true, 0]);
    const m = await I.run(base({ sheets: fakeSheets(FILES()), db: fakeDb(), caps: { tabs: 2 } }));
    check('a file with more tabs than the cap stops the run before any tab is read', [/more than 2 tabs/.test(m.stopped), m.tabs], [true, 0]);
  }
  {
    let clock = 5000; const waits = [];
    await I.run(base({ sheets: fakeSheets(FILES()), db: fakeDb(), now: () => clock, sleep: async ms => { waits.push(ms); clock += ms; } }));
    check('requests are at least 1.1 seconds apart', [waits.length, waits.every(w => w === 1100)], [6, true]);
  }
  {
    const n = await I.run(base({ sheets: fakeSheets({ C: FILES().C }), db: fakeDb() }));
    check('a file that cannot be opened is counted, the other is still read, and the error\'s words are not kept', [n.files, n.unread, n.parsed], [1, ['nyc-progress (the file)'], 2]);
  }
  {
    const files = { P: { '123-45-6789': sheet('1 Example Street', '1', 'Jo Buyer', 1) }, C: {} };
    const n = await I.run(base({ sheets: fakeSheets(files), db: fakeDb() }));
    check('a tab whose own title holds a private number is refused', [n.titleRefused, n.parsed], [1, 0]);
  }

  {
    const db = fakeDb(), files = FILES();
    await I.run(base({ sheets: fakeSheets(files), db, apply: true }));
    files.C = {};
    const n = await I.run(base({ sheets: fakeSheets(files), db, apply: true }));
    check('a file that answers with no tabs at all is not believed: nothing is marked gone', [n.gone, n.unread, db.t.deal_records.filter(r => r.gone_at).length], [0, ['nyc-closed (the file)'], 0]);
  }

  {
    const n = await I.run(base({ sheets: fakeSheets(FILES()), db: fakeDb(), ids: { 'nyc-progress': 'P' } }));
    check('a file not named in deals.json is said, not passed over', [n.files, n.unread], [1, ['nyc-closed (the file)']]);
  }

  /* ---------- places ---------- */
  {
    const GP = require('../assets/js/places.js');
    const key = GP.buildingKey({ address: '100 Example Street', unit: '4A' }, 'NYC');
    const db = fakeDb({ buildings: [{ id: 'b1', key }] });
    const n = await I.run(base({ sheets: fakeSheets(FILES()), db }));
    check('a record whose building is known is matched to it; nothing is made', [n.buildingsMatched, n.placesMatched, db.writes], [key ? 1 : 0, 0, []]);
  }

  /* ---------- the file itself ---------- */
  {
    const src = fs.readFileSync(path.join(__dirname, '..', 'helper', 'deals', 'import.js'), 'utf8');
    check('import.js never names Asana\'s client, the seller tables or a paid service', /require\([^)]*(asana|usage|claude)|deal_sellers|deal_seller_changes|save_deal_sellers/i.test(src), false);
    check('import.js prints only its report and fixed lines', (src.match(/console\.log\(/g) || []).length, 3);
    check('import.js prints an error\'s words only when it wrote them itself', [/e\.plain \? e\.message/.test(src), (src.match(/e\.message/g) || []).length], [true, 1]);
    check('import.js is not on the helper\'s schedule', ['schedule.js', 'runner.js', 'server.js'].some(f => /deals\/import/.test(fs.readFileSync(path.join(__dirname, '..', 'helper', f), 'utf8'))), false);
  }

  fs.rmSync(tmp, { recursive: true, force: true });
  if (failures.length) {
    console.log(pass + ' passed, ' + failures.length + ' failed\n');
    failures.forEach(f => console.log('  FAIL ' + f));
    process.exit(1);
  }
  console.log(pass + ' passed');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
