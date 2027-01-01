/* ============================================================
   A price change and a contract price, the desktop app's half (helper/price-write.js): one row, one number in one field of one Asana task, once,
   or one sentence why not. Then the same change through the sync (helper/asana/apply.js): one line in the listing's log, never two.
   Made-up figures, an in-memory database and a fake Asana: nothing here reaches anything real.
     node scripts/test-price-write.js
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-price-write-'));
process.env.GVC_HELPER_HOME = HOME;
globalThis.fetch = async () => { throw new Error('a real fetch was made'); };
const AW = require('../helper/asana-write.js');
const PF = require('../assets/js/price-fix.js');
const { asanaWritePoll } = require('../helper/runner.js');
const S = PF.SAY;

let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  if (!ok) console.log('  FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got));
}
const copy = x => JSON.parse(JSON.stringify(x));
const NOW = new Date('2027-03-10T17:00:00Z');
const ago = min => new Date(NOW.getTime() - min * 60000).toISOString();
const PROJECT = { NYC: 'P1', NJ: 'P2', FL: 'P3' };
const CFG = { asanaToken: 'tok', asana: { listings: PROJECT } };
const CUR = '💵 Current Price', ORI = '💵 Original Price', CON = '💵 Contract Price';
const GID = { [CUR]: 'f-cur', [ORI]: 'f-ori', [CON]: 'f-con' };

class ConflictError extends Error { constructor() { super('conflict'); this.name = 'ConflictError'; } }
function fakeDb(T) {
  const db = { T, said: [], failUpdate: null, conflicts: 0 };
  const where = (rows, w) => (w || []).reduce((r, f) => { const m = /^([a-z_]+)=in\.\(([^)]*)\)$/.exec(f); if (!m) throw new Error('not a filter: ' + f); return r.filter(x => m[2].split(',').includes(x[m[1]])); }, rows);
  const match = (r, m) => Object.keys(m || {}).every(k => r[k] === m[k]);
  return Object.assign(db, {
    select: async (t, m, cols, o) => {
      let r = where((T[t] || []).filter(x => match(x, m)), o && o.where);
      if (o && o.order) { const [k, d] = o.order.split('.'); r = r.slice().sort((a, b) => String(a[k]).localeCompare(String(b[k])) * (d === 'desc' ? -1 : 1)); }
      return copy(o && o.limit ? r.slice(0, o.limit) : r);
    },
    update: async (t, m, patch, o) => {
      if (db.failUpdate && db.failUpdate(t, patch)) throw new Error('database away');
      if (t === 'properties' && db.conflicts-- > 0) throw new ConflictError();
      const hit = (T[t] || []).filter(x => match(x, m)); hit.forEach(x => Object.assign(x, copy(patch), t === 'properties' ? { version: (x.version || 0) + 1 } : {})); return copy(hit);
    },
    insert: async (t, rows) => { (T[t] = T[t] || []).push(...copy([].concat(rows))); return rows; },
    upsert: async (t, rows) => { if (rows[0].kind === PF.KIND) db.said.push(rows[0].detail); return rows; },
    rpc: async () => ({ ok: true })
  });
}

function fakeAsana(t, o) {
  const a = { task: t, calls: [], puts: [], gets: 0 };
  const ok = data => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data }) });
  const no = status => ({ ok: false, status, headers: { get: () => '1' } });
  a.fetch = async (url, init) => {
    const p = String(url).replace('https://app.asana.com/api/1.0', '');
    if (/\?opt_fields=followers\.gid$/.test(p)) return ok({ followers: Array.from({ length: o.followers || 0 }, (_, i) => ({ gid: 'f' + i })) });
    a.calls.push(init.method + ' ' + p.split('?')[0]);
    if (p.split('?')[0] !== '/tasks/500' || o.missing) return no(404);
    if (init.method === 'GET') { a.gets++; if (o.onGet) o.onGet(a); if (o.getFails && o.getFails(a)) throw new Error('network'); return ok(copy(a.task)); }
    const body = JSON.parse(init.body).data;
    a.puts.push(body);
    const how = o.put ? o.put(a, body) : null;
    if (how === 'network') throw new Error('network');
    if (typeof how === 'number') return no(how);
    if (how !== 'nothing') a.set(body);
    return ok(how === 'nothing' ? {} : copy(a.task));
  };
  a.set = body => Object.keys(body.custom_fields).forEach(g => { a.task.custom_fields.find(f => f.gid === g).number_value = body.custom_fields[g]; });
  a.say = (name, v) => { a.task.custom_fields.find(f => f.name === name).number_value = v; };
  return a;
}
const SECTION = { Pitch: 'Pitch', Prep: 'In Prep to List', Live: 'Active', 'Accepted offer': 'Accepted Offer', 'In contract': 'In Contract', Sold: 'Post-Closing' };
const STATUS = { Pitch: 'Pitch', Prep: 'In Prep', Live: 'Active', 'Accepted offer': 'Accepted Offer', 'In contract': 'In Contract', Sold: 'Sold' };
function task(o) {
  const text = Object.assign({ 'Deal Side': 'List Side', 'Sale/Rent': o.kind === 'rental' ? 'For Rent' : 'For Sale', 'Listing Status': STATUS[o.stage] }, o.text || {});
  const nums = Object.assign({ [CUR]: 2000000, [ORI]: 2200000, [CON]: null }, o.nums || {});
  return Object.assign({ gid: '500', name: '9 Made Up Rd - 2' + (o.kind === 'rental' ? ' (Rental)' : ''), completed: false, memberships: [{ project: { gid: PROJECT[o.market] }, section: { name: SECTION[o.stage] } }],
    custom_fields: Object.keys(text).map(n => ({ gid: 'x-' + n, name: n, type: 'enum', resource_subtype: 'enum', display_value: text[n], enum_value: text[n] ? { name: text[n] } : null }))
      .concat(Object.keys(nums).filter(n => nums[n] !== undefined).map(n => ({ gid: GID[n], name: n, type: 'number', resource_subtype: 'number', number_value: nums[n], display_value: nums[n] === null ? null : String(nums[n]) }))) }, o.task || {});
}

/* one ask, run once. what: 'current' | 'original' | 'contract' */
async function go(o) {
  o = Object.assign({ market: 'NYC', kind: 'sale', stage: 'Live', what: 'current', from: 2000000, to: 1900000 }, o || {});
  const contract = o.what === 'contract';
  const p = Object.assign({ id: 'me', version: 1, market: o.market, kind: o.kind, side: 'list', stage: o.stage, dev_project_id: null, asana_gid: '500', label: '9 Made Up Rd - 2', core: {}, de: null,
    asana: { gid: '500', name: '9 Made Up Rd - 2', fields: {} } }, o.p || {});
  const row = Object.assign({ id: 'w1', property_id: 'me', task_gid: '500', field: contract ? 'contract' : 'price', asana_field: PF.ASANA[o.what],
    value: Object.assign(contract ? {} : { field: o.what }, { from: o.from, to: o.to, stage: o.stage }), status: 'waiting', asked_by: 'Sam', asked_at: ago(1) }, o.row || {});
  const T = Object.assign({ properties: [p], asana_writes: [row], changes: [], notices: [], sync_state: [], members: [{ user_id: 'Sam', name: 'Sam', role: 'owner', active: true }] }, o.T || {});
  const db = fakeDb(T), a = fakeAsana(task(o), o), logs = [], sent = [];
  db.failUpdate = o.failUpdate || null; db.conflicts = o.conflicts || 0;
  const dir = fs.mkdtempSync(path.join(HOME, 'h-'));
  if (o.sw !== null) fs.writeFileSync(path.join(dir, 'fix-write.json'), JSON.stringify(o.sw || { on: true, markets: ['NYC', 'NJ', 'FL'], prices: true }));
  if (o.count !== undefined) fs.writeFileSync(path.join(dir, 'price-write-count.json'), o.count);
  const run = () => AW.writeWaiting({ db, cfg: CFG, fetch: a.fetch, home: dir, now: NOW, sleep: async () => {}, log: m => logs.push(m), onSent: w => sent.push(w.id), nameState: { at: 0 }, priceState: { at: 0 }, fixLooked: o.looked || new Set() });
  const noisy = [], was = console.log; console.log = m => { noisy.push(String(m)); };
  let result; try { result = await run(); } finally { console.log = was; }
  return { result, row: T.asana_writes[0], T, a, db, logs: logs.concat(noisy), sent, dir, run, ask: T.properties[0].asana.priceAsk, is: [T.asana_writes[0].status, T.asana_writes[0].error || null, a.puts.length] };
}
const refused = async (name, said, o) => { const r = await go(o); check(name, [r.is, r.T.changes.length, !!r.ask], [['failed', said, 0], 0, false]); return r; };
const passes = async (name, o) => { const r = await go(o); check(name, r.is, ['done', null, 1]); return r; };
const C = o => Object.assign({ what: 'contract', stage: 'In contract', from: null, to: 1850000 }, o);

(async () => {
  /* ---------- the write itself ---------- */
  {
    const r = await passes('a Current Price: done', {});
    check('one PUT of one number in one field', r.a.puts, [{ custom_fields: { 'f-cur': 1900000 } }]);
    check('the run, the count, the read back, the word', [r.result, r.sent, JSON.parse(fs.readFileSync(path.join(r.dir, 'price-write-count.json'), 'utf8')), r.row.done_at, r.db.said], [{ done: 1, failed: 0 }, ['w1'], { day: '2027-03-10', n: 1 }, NOW.toISOString(), ['on:NYC,NJ,FL']]);
    check('what the Errors page reads is left on the listing, the rest of it kept', r.T.properties[0].asana, { gid: '500', name: '9 Made Up Rd - 2', fields: {}, priceAsk: { field: 'current', from: 2000000, to: 1900000, at: NOW.toISOString(), elliman: null } });
    check('no line of its own where the sync writes one', r.T.changes, []);
    check('no figure in the log', /1900000|1,900,000|2000000/.test(r.logs.join()), false);
  }
  for (const market of ['NYC', 'NJ', 'FL']) for (const kind of ['sale', 'rental']) for (const stage of ['Pitch', 'Prep', 'Live', 'Accepted offer', 'In contract'])
    await passes(market + ' ' + kind + ' at ' + stage, { market, kind, stage });
  for (const stage of ['Pitch', 'Prep']) {
    const r = await passes('the Original Price while Current is blank, at ' + stage, { stage, what: 'original', from: 2200000, nums: { [CUR]: null } });
    check('only Original Price is written', r.a.puts, [{ custom_fields: { 'f-ori': 1900000 } }]);
    await refused('Current was filled in since: the Original Price is not touched, at ' + stage, S.changed, { stage, what: 'original', from: 2200000 });
    await refused('Current was emptied since: not written over, at ' + stage, S.changed, { stage, nums: { [CUR]: null } });
  }
  await passes('a blank Current at Live is filled', { from: null, nums: { [CUR]: null } });
  await passes('0 is a blank', { from: null, nums: { [CUR]: 0 } });
  {
    const r = await passes('Elliman\'s price at the time is kept with it', { p: { de: { price: 2000000 } } });
    check('elliman', r.ask.elliman, 2000000);
    const k = await passes('the note survives two saves of the listing meanwhile', { conflicts: 2 });
    check('kept', !!k.ask, true);
  }

  /* ---------- the contract price, kept apart ---------- */
  {
    const r = await passes('a contract price: done', C());
    check('only Contract Price is written', r.a.puts, [{ custom_fields: { 'f-con': 1850000 } }]);
    check('nothing is left anywhere but its row: no log line, no note, no read back, no figure in the app\'s log', [r.T.changes, 'priceAsk' in r.T.properties[0].asana, r.sent, /1850000|1,850,000/.test(r.logs.join()), r.logs.includes('contract price: done')], [[], false, [], false, true]);
  }
  for (const stage of ['Accepted offer', 'Sold']) await passes('a contract price at ' + stage, C({ stage }));
  await passes('a contract price on a finished task', C({ stage: 'Sold', task: { completed: true } }));
  await refused('a contract price on an Active listing', S.fit, C({ stage: 'Live' }));
  await refused('a rental has none', S.fit, C({ kind: 'rental' }));
  {
    const r = await refused('another contract price is there', S.changed, C({ nums: { [CON]: 1700000 } }));
    check('what was there goes only in its own row', [r.row.seen, /1700000/.test(r.logs.join())], [{ v: 1700000 }, false]);
  }

  /* ---------- before Asana is asked ---------- */
  {
    const r = await refused('over ten minutes old', S.old, { row: { asked_at: ago(11) } });
    check('too old: Asana is not asked', r.a.calls, []);
    const said = await require('../helper/price-write.js').writePriceRow({ asked_at: ago(11) }, { at: NOW }).then(() => null, e => e.said);
    check('its own age is asked again as it is written', said, S.old);
    const off = await refused('switched off for its market', S.dark, { sw: { on: true, markets: ['NJ'], prices: true } });
    check('switched off for its market: Asana is not asked', off.a.calls, []);
  }
  await refused('linked to another task now', S.link, { p: { asana_gid: '501' } });
  await refused('no such listing', S.link, { row: { property_id: 'nobody' } });
  await refused('the stage here has moved on', S.moved, { p: { stage: 'In contract' } });
  for (const [name, value] of [['a bare number', 1900000], ['no field', { from: 2000000, to: 1900000, stage: 'Live' }], ['another field', { field: 'contract', from: 2000000, to: 1900000, stage: 'Live' }], ['too small', { field: 'current', from: 2000000, to: 499, stage: 'Live' }],
    ['too big', { field: 'current', from: 2000000, to: 500000001, stage: 'Live' }], ['cents', { field: 'current', from: 2000000, to: 1900000.5, stage: 'Live' }], ['words', { field: 'current', from: 2000000, to: '1900000', stage: 'Live' }]])
    await refused('not an ask\'s shape: ' + name, S.wrong, { row: { value } });
  await refused('whoever asked has left the team', 'whoever asked can\'t change this listing now', { T: { members: [] } });

  /* ---------- the task as Asana has it now ---------- */
  await refused('in another project', S.link, { task: { memberships: [{ project: { gid: 'P9' }, section: { name: 'Active' } }] } });
  await refused('gone', S.gone, { missing: true });
  await refused('marked a duplicate', S.duplicate, { task: { name: '9 Made Up Rd - 2 [Duplicate]' } });
  await refused('marked complete', S.complete, { task: { completed: true } });
  await refused('moved to another section', S.moved, { task: { memberships: [{ project: { gid: 'P1' }, section: { name: 'Accepted Offer' } }] } });
  await refused('another status', S.moved, { text: { 'Listing Status': 'Accepted Offer' } });
  await passes('no status: the section says it', { text: { 'Listing Status': null } });
  await refused('a rental now', S.kind, { text: { 'Sale/Rent': 'For Rent' } });
  await refused('both now', S.kind, { text: { 'Sale/Rent': 'For Sale or Rent' } });
  await refused('neither', S.kind, { text: { 'Sale/Rent': null } });
  await refused('a sale now, for a rental', S.kind, { kind: 'rental', text: { 'Sale/Rent': 'For Sale' }, task: { name: '9 Made Up Rd - 2' } });
  await refused('a house still under its development', S.fit, { stage: 'Prep', p: { dev_project_id: 'd1' }, task: { memberships: [{ project: { gid: 'P1' }, section: { name: '🏗️TJ New Dev' } }] } });
  await passes('a development\'s home on the market', { p: { dev_project_id: 'd1' } });
  await refused('our purchase', S.fit, { p: { side: 'buy' } });
  await refused('no such field', S.field, { nums: { [CUR]: undefined, [ORI]: 2200000 }, from: null });
  {
    const t = task({ kind: 'sale', stage: 'Live', market: 'NYC' }).custom_fields.map(f => (f.name === CUR ? Object.assign({}, f, { type: 'text', resource_subtype: 'text' }) : f));
    await refused('the field is no longer a number', S.number, { task: { custom_fields: t } });
    const r = await go({ sw: null }), other = await require('../helper/price-write.js').runPriceRow(Object.assign({}, r.row, { id: 'taken' }), { db: r.db, clock: () => NOW, sent: () => {}, log: () => {}, call: async () => { throw new Error('asked'); } });
    check('a row someone else has taken is left alone', [other, r.a.calls], [null, []]);
  }
  {
    const r = await refused('another price is there', S.changed, { nums: { [CUR]: 1950000 } });
    check('what was there is kept for the page', r.row.seen, { v: 1950000 });
    check('emptied since: kept as nothing', (await refused('emptied since', S.changed, { nums: { [CUR]: null } })).row.seen, { v: null });
    const there = await go({ nums: { [CUR]: 1900000 } });
    check('already that price: done, nothing sent, nothing noted', [there.is, there.T.changes.length, !!there.ask, fs.existsSync(path.join(there.dir, 'price-write-count.json'))], [['done', null, 0], 0, false, false]);
  }
  // changed by hand in the moment between the first look and the send
  for (const [name, said, hit] of [['the price', S.changed, a => a.say(CUR, 1950000)], ['the stage', S.moved, a => { a.task.memberships[0].section.name = 'Accepted Offer'; }], ['ticked complete', S.complete, a => { a.task.completed = true; }]])
    await refused('changed by hand just before the send: ' + name, said, { onGet: a => { if (a.gets === 2) hit(a); } });

  /* ---------- the day, the people, the send ---------- */
  await refused('the day\'s thirty are used', S.cap, { count: '{"day":"2027-03-10","n":30}' });
  await passes('the thirtieth goes', { count: '{"day":"2027-03-10","n":29}' });
  await refused('a damaged count', S.count, { count: '{oops' });
  {
    const r = await refused('the people of the price change steps are counted: 47 and 4', 'that would tell 51 people at once, and the limit is 50', { followers: 47 });
    check('nothing was sent, so it isn\'t one of the day\'s thirty', JSON.parse(fs.readFileSync(path.join(r.dir, 'price-write-count.json'), 'utf8')).n, 0);
  }
  await passes('46 and 4', { followers: 46 });
  await passes('New Jersey adds 2', { market: 'NJ', followers: 48 });
  await passes('an Original Price adds none', { stage: 'Prep', what: 'original', from: 2200000, nums: { [CUR]: null }, followers: 50 });
  await passes('a contract price adds none', C({ followers: 50 }));
  {
    for (const how of ['network', 500]) await passes('no clear answer (' + how + '), but it landed', { put: (a, b) => { a.set(b); return how; } });
    check('a server error and it is not there yet: it may still land, so never "did not save it"', [(await go({ put: () => 500 })).is, (await go({ put: () => 'network' })).is], Array(2).fill(['failed', S.maybe, 1]));
    check('an answer that says nothing is looked at again', (await go({ put: () => 'nothing' })).is, ['failed', S.unsaved, 1]);
    for (const landed of [true, false]) {
      let down = true;
      const r = await go({ put: (a, b) => { if (landed) a.set(b); return 500; }, getFails: a => a.puts.length > 0 && down, p: { de: { price: 2000000 }, core: { price: 2000000, facts: { price: { value: 2000000, source: 'DE', bySource: { DE: 2000000 } } } } } });
      const first = r.is; down = false; await r.run();
      check('no answer, and no read back either: looked up on the next run, never sent again (' + (landed ? 'it landed' : 'it didn\'t') + ')', [first, r.row.status, r.a.puts.length, r.T.changes.length, !!r.T.properties[0].asana.priceAsk], [['working', null, 1], landed ? 'done' : 'working', 1, landed ? 1 : 0, landed]);
    }
    check('something else is there afterwards', (await go({ put: a => { a.say(CUR, 1); return 500; } })).is, ['failed', S.maybe, 1]);
    check('refused by Asana', (await go({ put: () => 400 })).is, ['failed', S.no, 1]);
    const r = await go({ put: a => { a.say(CUR, 1950000); return 429; } });
    check('busy, and changed by hand during the wait: not written over', [r.is, r.a.task.custom_fields.find(f => f.name === CUR).number_value], [['failed', S.changed, 1], 1950000]);
    check('busy once: sent again', (await go({ put: a => (a.puts.length === 1 ? 429 : null) })).is, ['done', null, 2]);
  }

  /* ---------- left half-done, old rows, the switch ---------- */
  for (const [name, o, held] of [['an asking price', {}, { [CUR]: 1900000 }], ['a contract price', C(), { [CON]: 1850000 }]]) {
    let r = await go(Object.assign({}, o, { row: { status: 'working' }, nums: held }));
    check(name + ' half-done and there: done, never sent', [r.is, r.T.changes.length], [['done', null, 0], 0]);
    const looked = new Set();
    r = await go(Object.assign({}, o, { row: { status: 'working' }, looked })); await r.run();
    check(name + ' half-done, not there yet: asked once, left as it is', [r.is, r.a.calls.length], [['working', null, 0], 1]);
    r = await go(Object.assign({}, o, { row: { status: 'working', value: 1900000 }, nums: held }));
    check(name + ' half-done in a shape that isn\'t ours: Asana is not asked', [r.is, r.a.calls], [['working', null, 0], []]);
    r = await go(Object.assign({}, o, { row: { status: 'working', asked_at: ago(11) } }));
    check(name + ' half-done for ten minutes: nobody knows', r.is, ['failed', S.unsure, 0]);
    r = await go(Object.assign({}, o, { row: { asked_at: ago(11) }, sw: null }));
    check(name + ' too old is failed with the switch off, Asana not asked', [r.is, r.a.calls], [['failed', S.old, 0], []]);
    for (const [why, sw] of [['no file', null], ['no prices', { on: true, markets: ['NYC'], names: true, steps: true }], ['prices as a word', { on: true, markets: ['NYC'], prices: 'true' }], ['on is not true', { on: false, markets: ['NYC'], prices: true }]]) {
      r = await go(Object.assign({}, o, { sw }));
      check(name + ', off (' + why + '): waits, Asana not asked', [r.is, r.a.calls, r.db.said], [['waiting', null, 0], [], []]);
    }
  }
  {
    const r = await go({ failUpdate: (t, patch) => t === 'asana_writes' && patch.status === 'done' });
    check('written, but the row can\'t be marked: left half-done', r.is, ['working', null, 1]);
    r.db.failUpdate = null; await r.run();
    check('and the next run finds it there', [r.row.status, r.a.puts.length], ['done', 1]);
    const look = async (sw, field) => {
      const dir = fs.mkdtempSync(path.join(HOME, 'l-'));
      fs.writeFileSync(path.join(dir, 'fix-write.json'), JSON.stringify(sw));
      return asanaWritePoll({ asanaToken: 'tok', home: dir }, fakeDb({ asana_writes: [{ id: 'w', status: 'waiting', field }], notices: [] }))();
    };
    check('the fifteen-second look starts the writer for either, only while on', [await look({ on: true, markets: ['NYC'], prices: true }, 'price'), await look({ on: true, markets: ['NYC'], prices: true }, 'contract'), await look({ on: true, markets: ['NYC'], names: true }, 'price')], [true, true, false]);
  }

  {
    // two in one run, and the switch is taken off while the first is being written
    const T = { asana_writes: ['w1', 'w2'].map((id, i) => ({ id, property_id: 'me', task_gid: '500', field: 'price', asana_field: CUR, value: { field: 'current', from: 2000000, to: 1900000 - i, stage: 'Live' }, status: 'waiting', asked_by: 'Sam', asked_at: ago(2 - i) })) };
    let dir = null;
    const r = await go({ T, put: () => { dir = fs.readdirSync(HOME).filter(x => /^h-/.test(x)).map(x => path.join(HOME, x)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0]; fs.writeFileSync(path.join(dir, 'fix-write.json'), '{"on":true,"markets":["NYC"]}'); } });
    check('the switch is read again before each one', [dir === r.dir, r.T.asana_writes.map(w => w.status)], [true, ['done', 'waiting']]);
  }

  /* ---------- the listing's log: the app and the sync together write one line, in every case ---------- */
  {
    const core = (v, source, by) => ({ price: v, facts: { price: { value: v, source, bySource: by } } });
    const note = async o => (await go(o)).T.changes;
    check('the page\'s price is Asana\'s: the sync says it, not the app', await note({ p: { core: core(2000000, 'Asana', { Asana: 2000000 }) } }), []);
    const el = { p: { de: { price: 2000000 }, core: core(2000000, 'DE', { DE: 2000000, Asana: 2000000 }) } };
    check('Elliman\'s price stays on the page: the app says it', await note(el), [{ property_id: 'me', field: null, note: PF.logNote(1900000, 2000000), asked_by: 'Sam', source: 'Helper' }]);
    check('Current filled with the figure already taken from Original', (await note({ from: null, to: 2200000, nums: { [CUR]: null }, p: { core: core(2200000, 'Asana', { Asana: 2200000 }), asana: { gid: '500', name: 'x', fields: { [ORI]: 2200000 } } } })).length, 1);
    check('half-done at a restart, and the sync has said it already: not said twice', (await go({ row: { status: 'working' }, nums: { [CUR]: 1900000 }, p: { core: core(1900000, 'Asana', { Asana: 1900000 }) } })).T.changes, []);
    check('an Original Price is the sync\'s to say', await note({ stage: 'Prep', what: 'original', from: 2200000, nums: { [CUR]: null }, p: el.p }), []);
    check('a contract price never', await note(C({ p: el.p })), []);
  }

  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
