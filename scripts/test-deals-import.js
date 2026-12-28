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
  // A closed update or delete changes no row and raises nothing; a closed insert is an error that quotes the row.
  const corrected = dealId => t.deal_records.some(r => r.id === dealId && r.corrected_at);
  return { t, writes,
    select: async table => {
      if (o.missing && /^deal_/.test(table)) { const e = new Error('not found'); e.status = 404; throw e; }
      return t[table].map(r => Object.assign({}, r));
    },
    insert: async (table, rows) => {
      const list = Array.isArray(rows) ? rows : [rows];
      writes.push('insert ' + table);
      if (o.refusePeople && table === 'deal_parties' && list.some(r => o.refusePeople(r))) throw new Error('row refused: ' + JSON.stringify(list[0]));
      if (table === 'deal_parties' && list.some(r => corrected(r.deal_id))) throw new Error('new row violates row-level security: ' + JSON.stringify(list[0]));
      const made = list.map(r => Object.assign({ id: 'id' + next++, version: 1, corrected_at: null, gone_at: null, source_hash: null }, r));
      t[table].push(...made);
      return made.map(r => Object.assign({}, r));
    },
    update: async (table, m, patch, opt) => {
      writes.push('update ' + table);
      if (o.failHash && table === 'deal_records' && patch.source_hash && o.failHash(patch)) throw new Error('timeout while writing ' + JSON.stringify(patch));
      const hit = t[table].filter(match(m)).filter(r => !opt || opt.version === undefined || r.version === opt.version).filter(r => table !== 'deal_records' || !r.corrected_at);
      if (!hit.length) { const e = new Error('conflict'); e.name = 'ConflictError'; throw e; }
      hit.forEach(r => { Object.assign(r, patch); r.version = (r.version || 1) + 1; });
      return hit;
    },
    remove: async (table, m) => { writes.push('remove ' + table); if (!Object.keys(m).length) throw new Error('empty match'); t[table] = t[table].filter(r => !match(m)(r) || (table === 'deal_parties' && corrected(r.deal_id))); return []; }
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

  /* ---------- a deal fell through, then its tab holds a new buyer's contract (0065) ---------- */
  {
    const files = { P: { 'One': sheet('100 Example Street', '4A', 'Jo Buyer', 1000000).concat([['Signed Contract:', '11/3/2026']]) }, C: { 'Two': sheet('200 Sample Avenue', '2B', 'Lee Buyer', 2000000) } }, db = fakeDb();
    backup('supabase-backup-fell', 5, { deal_records: 0, deal_parties: 0 });
    const go = () => I.run(base({ sheets: fakeSheets(files), db, apply: true })), one = () => db.t.deal_records.filter(r => r.source === 'nyc-progress');
    const buyers = id => db.t.deal_parties.filter(p => p.deal_id === id && p.role === 'purchaser').map(p => p.name);
    await go(); Object.assign(one()[0], { fell_at: '2026-12-02T03:00:00Z', fell_from: 'p1' });   // 1 December in New York
    files.P.One[7][1] = 1100000; let n = await go();
    check('fell through, the same contract: the record is changed in place and keeps its mark', [n.setAside, n.changed, one().length, one()[0].sale_price, !!one()[0].fell_at], [0, 1, 1, 1100000, true]);
    const all = r => [r.source_tab, !!r.fell_at, !!r.gone_at, r.contract_date, r.sale_price, buyers(r.id)];
    files.P.One[4][1] = 'Joseph Buyer'; n = await go();
    check('the buyer\'s first name spelled another way: still the same deal', [n.setAside, one().map(all)], [0, [['One', true, false, '2026-11-03', 1100000, ['Joseph Buyer']]]]);
    const OLD = ['One (fell through 1 Dec 2026)', true, true, '2026-11-03', 1100000, ['Joseph Buyer']];
    files.P.One[4][1] = 'Kim Newbuyer'; files.P.One[7][1] = 1200000; const before = JSON.stringify(db.t), dry = await I.run(base({ sheets: fakeSheets(files), db }));
    check('the dry run counts a new buyer and writes nothing', [dry.setAside, dry.fresh, JSON.stringify(db.t) === before], [1, 1, true]);
    n = await go();
    check('another buyer, before anything new is signed: the first record is set aside whole, still marked, and the tab starts a new one', [n.setAside, n.fresh, n.changed, n.failed, one().map(all)], [1, 1, 0, [], [OLD, ['One', false, false, '2026-11-03', 1200000, ['Kim Newbuyer']]]]);
    files.P.One[11][1] = '12/20/2026'; n = await go();
    check('that buyer signs: their own record takes the date, the first is as it was', [n.setAside, n.changed, one().map(all)], [0, 1, [OLD, ['One', false, false, '2026-12-20', 1200000, ['Kim Newbuyer']]]]);
    n = await go(); check('and the next run changes nothing', [n.unchanged, n.gone, n.setAside, one().length], [2, 0, 0, 2]);
    // the same buyer again, signed after the fall: one record, and the mark goes. An old date put right is no new signing
    const last = one()[1]; Object.assign(last, { fell_at: '2026-12-28T15:00:00Z', fell_from: 'p1' });
    files.P.One[11][1] = '12/21/2026'; n = await go(); const kept = [n.backOn, !!last.fell_at];
    files.P.One[11][1] = '1/4/2027'; n = await go(); check('the same buyer: a signing before the fall keeps the mark, one after it takes it off, in one record', [kept, n.backOn, n.setAside, last.fell_at, last.fell_from, one().length], [[0, true], 1, 0, null, null, 2]);
    // the buyer wiped from the tab: what was there is kept
    Object.assign(last, { fell_at: '2027-01-04T15:00:00Z' }); files.P.One[4][1] = ''; n = await go();
    check('the buyer wiped from the tab: the record is set aside with its buyer', [n.setAside, one().length, last.source_tab, buyers(last.id)], [1, 3, 'One (fell through 4 Jan 2027)', ['Kim Newbuyer']]);
    // who was on it can't be read: nothing is written over
    const now3 = one()[2]; Object.assign(now3, { fell_at: '2027-01-04T15:00:00Z' }); files.P.One[4][1] = 'Lou Third'; const sel = db.select; db.select = async (t, ...a) => { if (t === 'deal_parties') throw new Error('down'); return sel(t, ...a); };
    n = await go(); db.select = sel; check('the people can\'t be read: that tab is left for the next run', [n.failed, now3.sale_price, one().length], [['nyc-progress #1'], 1200000, 3]);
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
    check('apply: the record is inserted, its people next, its hash last', db.writes.slice(0, 3), ['insert deal_records', 'insert deal_parties', 'update deal_records']);
    check('apply: a new record ends at version 2 (one insert, one update)', db.t.deal_records.map(r => r.version), [2, 2, 2]);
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
    check('a changed record: its hash is cleared first, its people removed and added, its fields and hash last', db.writes.slice(0, 4), ['update deal_records', 'remove deal_parties', 'insert deal_parties', 'update deal_records']);
    check('the changed record has the new price and the same number of people', [db.t.deal_records.find(r => r.source_tab === 'One').sale_price, db.t.deal_parties.filter(p => p.deal_id === db.t.deal_records.find(r => r.source_tab === 'One').id).length], [1100000, 5]);
    check('the corrected record and its people are untouched', JSON.stringify(db.t.deal_parties.filter(p => p.deal_id === db.t.deal_records.find(r => r.source_tab === 'Two').id)) === twoPeople, true);
    const gone = db.t.deal_records.find(r => r.source_tab === 'Three');
    check('the missing tab\'s record is still there, with its people, marked gone', [!!gone.gone_at, db.t.deal_parties.filter(p => p.deal_id === gone.id).length, db.t.deal_records.length], [true, 5, 3]);
    check('nothing is ever deleted from the records', db.writes.includes('remove deal_records'), false);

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
    check('the failed record has no hash, so the next run does it again', db.t.deal_records.find(r => r.source_tab === 'Two').source_hash, null);
    check('the report of a failed run still holds no name', /Lee|Buyer|refused: \{/.test(I.report(n).join('\n')), false);
    const db2 = fakeDb(); db2.t.deal_records = db.t.deal_records; db2.t.deal_parties = db.t.deal_parties;
    const again = await I.run(base({ sheets: fakeSheets(FILES()), db: db2, apply: true }));
    check('the next run finishes it', [again.changed, again.unchanged, again.failed, db2.t.deal_records.every(r => r.source_hash)], [1, 2, [], true]);
  }

  {
    // the hash write itself fails: the record and its people are in, the hash is not
    let once = 1;
    const db = fakeDb({ failHash: () => once-- > 0 });
    const n = await I.run(base({ sheets: fakeSheets(FILES()), db, apply: true }));
    const one = db.t.deal_records.find(r => r.source_tab === 'One');
    check('a run that stops after the people and before the hash: counted as failed, people in, no hash', [n.failed, db.t.deal_parties.filter(p => p.deal_id === one.id).length, one.source_hash], [['nyc-progress #1'], 5, null]);
    check('its error text (which quotes the row) is in neither the report nor the counts', /timeout|Example|1000000/.test(I.report(n).join('\n') + JSON.stringify(n)), false);
    const again = await I.run(base({ sheets: fakeSheets(FILES()), db, apply: true }));
    check('the next run does it again, and leaves one set of people, not two', [again.changed, again.failed, db.t.deal_parties.filter(p => p.deal_id === one.id).length, !!one.source_hash], [1, [], 5, true]);
  }
  {
    // a changed record whose new people are refused: the old hash is already gone, so the next run does it again whatever the sheet says then
    const db = fakeDb(), files = FILES();
    await I.run(base({ sheets: fakeSheets(files), db, apply: true }));
    files.P.One = sheet('100 Example Street', '4A', 'Jo Newbuyer', 1000000);
    const db2 = fakeDb({ refusePeople: r => r.name === 'Jo Newbuyer' }); db2.t.deal_records = db.t.deal_records; db2.t.deal_parties = db.t.deal_parties;
    const n = await I.run(base({ sheets: fakeSheets(files), db: db2, apply: true }));
    check('a changed record that fails halfway has no hash left', [n.failed, db2.t.deal_records.find(r => r.source_tab === 'One').source_hash], [['nyc-progress #1'], null]);
    files.P.One = sheet('100 Example Street', '4A', 'Jo Buyer', 1000000);
    const db3 = fakeDb(); db3.t.deal_records = db2.t.deal_records; db3.t.deal_parties = db2.t.deal_parties;
    const again = await I.run(base({ sheets: fakeSheets(files), db: db3, apply: true }));
    check('so the next run writes it again even if the sheet is back as it was', [again.changed, db3.t.deal_parties.filter(p => p.deal_id === db3.t.deal_records.find(r => r.source_tab === 'One').id).length], [1, 5]);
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
