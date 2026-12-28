/* A deal that falls through, and who gets a place's Follow Up Boss list (supabase/migrations/0065_deal_fell_through.sql and its undo), in a
   local Postgres with every migration on it. Nothing live is read.   node scripts/test-fell-through-db.js */
'use strict';
const fs = require('fs'), path = require('path'), { PGlite } = require('@electric-sql/pglite');
const DIR = path.join(__dirname, '../supabase/migrations'), UNDO = fs.readFileSync(path.join(__dirname, '../supabase/undo/0065_undo.sql'), 'utf8');
let pass = 0; const failures = [];
const check = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g); };

(async () => {
  const STUBS = fs.readFileSync(path.join(__dirname, 'test-locks-db.js'), 'utf8').match(/const STUBS = `([\s\S]*?)`;/)[1];
  const db = new PGlite(), id = {}; await db.exec(STUBS);
  const PEOPLE = { matthew: ['owner'], helper: ['helper'], admin: ['admin'], opsnyc: ['ops', ['NYC']], opsfl: ['ops', ['FL']], mktg: ['marketing'], agent: ['team', ['NYC']], stranger: null };
  for (const k of Object.keys(PEOPLE)) id[k] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [k + '@gvcrealestateteam.com'])).rows[0].id;
  const files = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort();
  for (const f of files) await db.exec(fs.readFileSync(path.join(DIR, f), 'utf8'));
  const file = n => fs.readFileSync(path.join(DIR, files.find(f => f.startsWith(n))), 'utf8'), SQL = file('0065_') + file('0066_') + file('0069_'), UNDO69 = fs.readFileSync(path.join(__dirname, '../supabase/undo/0069_undo.sql'), 'utf8'), UNDO66 = fs.readFileSync(path.join(__dirname, '../supabase/undo/0066_undo.sql'), 'utf8'); await db.exec(SQL);
  for (const k of Object.keys(PEOPLE)) if (PEOPLE[k]) await db.query('insert into public.members (user_id, name, initials, role, markets, active) values ($1, $2, \'XX\', $3, $4, true) on conflict (user_id) do update set role = excluded.role, markets = excluded.markets, active = true', [id[k], k, PEOPLE[k][0], PEOPLE[k][1] || null]);

  const sup = async (q, a) => (await db.query(q, a || [])).rows;
  const as = async (who, q, a) => {
    await db.exec('begin; set local role ' + (who === 'anon' ? 'anon' : 'authenticated')); await db.query("select set_config('request.jwt.claim.sub', $1, true)", [id[who] || '']);
    try { const r = (await db.query(q, a || [])).rows; await db.exec('commit'); return r; } catch (e) { await db.exec('rollback'); throw e; }
  };
  const ok = (who, q, a) => as(who, q, a).then(() => true, () => false);

  /* ---------- a listing, its place and its sheets ---------- */
  let n = 0;
  const place = async () => { n++; return (await sup("insert into public.places (market, key, slug, address) values ('NYC', $1, $1, $1) returning id", ['pl' + n]))[0].id; };
  const listing = async (pl, stage, more) => { n++; const r = Object.assign({ slug: 's' + n, label: 'L' + n, market: 'NYC', kind: 'sale', side: 'list', stage, place_id: pl }, more), k = Object.keys(r);
    return (await sup('insert into public.properties (' + k.join() + ') values (' + k.map((_, i) => '$' + (i + 1)).join() + ') returning id', k.map(x => r[x])))[0].id; };
  const sheet = async (pl, more) => { n++; const r = Object.assign({ source: 'nyc-progress', source_tab: 't' + n, side: 'list', place_id: pl }, more), k = Object.keys(r);
    return (await sup('insert into public.deal_records (' + k.join() + ') values (' + k.map((_, i) => '$' + (i + 1)).join() + ') returning id', k.map(x => r[x])))[0].id; };
  const rec = async d => (await sup('select fell_at, fell_from, corrected_at, version, contract_date::text c from public.deal_records where id = $1', [d]))[0];
  const fell = async d => !!(await rec(d)).fell_at;
  const to = (l, stage, who) => as(who || 'helper', 'update public.properties set stage = $2 where id = $1 returning stage', [l, stage]);

  { // the mark, by whoever moves the stage
    const p = await place(), l = await listing(p, 'In contract'), a = await sheet(p), both = await sheet(p, { side: 'both' }), buy = await sheet(p, { side: 'buy' }), none = await sheet(p, { side: null }), closed = await sheet(p, { source: 'nyc-closed' }),
      gone = await sheet(p, { gone_at: '2026-01-01' }), other = await sheet(await place());
    await to(l, 'Live');
    check('In contract to Active: the open list-side sheets at the place are marked; a purchase, no side, a closed one, one gone from the file and another place are not', [await fell(a), await fell(both), await fell(buy), await fell(none), await fell(closed), await fell(gone), await fell(other)], [true, true, false, false, false, false, false]);
    const r = await rec(a); check('it names the listing, and is no correction', [r.fell_from === l, r.corrected_at, r.version], [true, null, 2]);
    await to(l, 'Accepted offer'); check('back into a deal soon after: a wrong move put right, so the marks go', [await fell(a), (await rec(a)).fell_from, await fell(both)], [false, null, false]);
    await to(l, 'Live', 'matthew'); check('the owner\'s own move marks too, from Accepted offer, and marks no correction', [await fell(a), (await rec(a)).corrected_at], [true, null]);
    await sup("update public.deal_records set fell_at = now() - interval '3 hours' where id = $1", [a]); await to(l, 'In contract');
    check('later than two hours it is a new deal: the old one stays fallen through', [await fell(a), await fell(both)], [true, false]);
    const next = await sheet(p); await to(l, 'Live'); check('and when the new one falls through as well, only it gets today', [Date.now() - Date.parse((await rec(a)).fell_at) > 3600e3, await fell(next)], [true, true]);
  }
  { // what marks nothing
    const got = [];
    for (const [from, stage, more] of [['Live', 'Off market'], ['In contract', 'Sold'], ['In contract', 'Off market'], ['Accepted offer', 'In contract'], ['Prep', 'Live'], ['In contract', 'Live', { kind: 'rental' }], ['In contract', 'Live', { side: 'buy' }]]) {
      const p = await place(), l = await listing(p, from, more), d = await sheet(p); await to(l, stage); got.push([(await sup('select stage from public.properties where id = $1', [l]))[0].stage === stage, await fell(d)]);
    }
    check('every other move, a rental and a purchase mark nothing, and are saved', got, Array(7).fill([true, false]));
    const p = await place(), l = await listing(p, 'In contract'), m = await listing(p, 'Accepted offer'), d = await sheet(p);
    await to(l, 'Live'); check('another listing at the place still in a deal: nothing is marked', await fell(d), false);
    await to(m, 'Live'); check('once that one goes back too, it is', await fell(d), true);
    const q = await listing(null, 'In contract'); check('a listing with no place is saved', (await to(q, 'Live'))[0].stage, 'Live');
    const p1 = await place(), p2 = await place(), s = await listing(p1, 'In contract'), old = await sheet(p1);
    await sup("update public.properties set stage = 'Live', place_id = $2 where id = $1", [s, p2]); check('stage and place changed in one save: the sheet at the old place is marked', await fell(old), true);
  }
  { // a fault never stops a stage
    const p = await place(), l = await listing(p, 'In contract'); await sheet(p);
    await db.exec("create function public.boom() returns trigger language plpgsql as $$ begin raise exception 'boom'; end $$; create trigger boom before update on public.deal_records for each row execute function public.boom()");
    check('a fault in the mark: the stage is still saved', (await to(l, 'Live'))[0].stage, 'Live');
    await db.exec('drop trigger boom on public.deal_records; drop function public.boom()');
  }
  { // the undo button, by role
    const p = await place(), got = {};
    for (const who of Object.keys(PEOPLE).concat('anon')) { const d = await sheet(p, { fell_at: '2026-12-01' }), can = await ok(who, 'select public.deal_back($1)', [d]); got[who] = [can, await fell(d), (await rec(d)).corrected_at]; }
    const Y = [true, false, null], N = [false, true, null];
    check('the undo: the owner, an admin and that market\'s ops manager; nobody else, the desktop app included; never a correction', got, { matthew: Y, helper: N, admin: Y, opsnyc: Y, opsfl: N, mktg: N, agent: N, stranger: N, anon: N });
    check('an unknown record is refused', await ok('matthew', "select public.deal_back('00000000-0000-4000-8000-000000000009')"), false);
  }
  { // moved to Active by mistake, put back after more than two hours: the mark stays until a person takes it off, and then all is as before
    const p = await place(), l = await listing(p, 'In contract'), d = await sheet(p, { contract_date: '2026-11-03' }); await to(l, 'Live');
    await sup("update public.deal_records set fell_at = now() - interval '5 hours' where id = $1", [d]); await to(l, 'In contract'); const kept = await fell(d);
    await as('opsnyc', 'select public.deal_back($1)', [d]); const r = await rec(d);
    check('a mistake put right late: still marked, then the button clears it, and the sheet is as it was', [kept, r.fell_at, r.fell_from, r.c, r.corrected_at], [true, null, null, '2026-11-03', null]);
  }
  { // a new buyer later: the first record stays marked through every move, and the next one is marked by its own fall only
    const p = await place(), l = await listing(p, 'In contract'), first = await sheet(p, { contract_date: '2026-09-01' }); await to(l, 'Live');
    await sup("update public.deal_records set fell_at = '2026-10-01T15:00:00Z' where id = $1", [first]);
    await to(l, 'Accepted offer'); const second = await sheet(p, { contract_date: '2026-12-10' }); await to(l, 'In contract'); await to(l, 'Sold');
    check('a new buyer after a deal that fell through: the first record stays marked, the new one is not', [await fell(first), await fell(second)], [true, false]);
  }
  { // set aside for the next buyer, then the listing is back in a deal within 2 hours (0066)
    const run = async () => { const p = await place(), l = await listing(p, 'In contract'), d = await sheet(p); await to(l, 'Live'); await as('helper', "update public.deal_records set gone_at = now(), source_tab = source_tab || ' (fell through)' where id = $1", [d]);
      const next = await sheet(p); await to(l, 'Accepted offer'); return [await fell(d), await fell(next)]; };
    check('a record set aside keeps its mark when the next offer comes within 2 hours', await run(), [true, false]);
    await db.exec(UNDO66); const before = await run(); await db.exec(file('0066_') + file('0069_')); check('...which 0065 alone took off, and 0066\'s undo puts back as it was', before, [false, false]);
    const fn = s => s.replace(/\r\n/g, '\n').match(/create or replace function public\.mark_deal_fell[\s\S]*?end \$\$;/)[0];
    const bk = s => s.replace(/\r\n/g, '\n').match(/create or replace function public\.deal_back[\s\S]*?end \$\$;/)[0];
    check('0066\'s undo is 0065\'s two functions word for word', [fn(UNDO66) === fn(file('0065_')), bk(UNDO66) === bk(file('0065_'))], [true, true]);
    const pl = await place(), kept = await sheet(pl, { fell_at: '2026-12-01T15:00:00Z' }), aside = await sheet(pl, { fell_at: '2026-12-01T15:00:00Z', gone_at: '2026-12-02T15:00:00Z' });
    for (const d of [kept, aside]) await as('matthew', 'select public.deal_back($1)', [d]);
    check('the button takes the mark off a sheet still in its file, never off one set aside', [await fell(kept), await fell(aside)], [false, true]);
  }
  { // a mark taken off is remembered (0069)
    const at = async d => (await sup('select fell_at, fell_before from public.deal_records where id = $1', [d]))[0], T = '2026-12-01T15:00:00.000Z', iso = x => x && new Date(x).toISOString();
    const pl = await place(), l = await listing(pl, 'In contract'), d = await sheet(pl); await to(l, 'Live'); const one = await at(d); await to(l, 'Accepted offer'); const two = await at(d);
    check('a new offer within 2 hours: the mark goes and its time is kept', [!!one.fell_at, one.fell_before, two.fell_at, iso(two.fell_before) === iso(one.fell_at)], [true, null, null, true]);
    await to(l, 'Live'); const three = await at(d); check('fell through again: marked afresh, the old time gone', [!!three.fell_at, three.fell_before], [true, null]);
    const b = await sheet(await place(), { fell_at: T }); await as('matthew', 'select public.deal_back($1)', [b]); const back = await at(b); check('the button keeps it too, and is no correction', [back.fell_at, iso(back.fell_before), (await rec(b)).corrected_at], [null, T, null]);
    await as('helper', 'update public.deal_records set fell_at = fell_before, fell_before = null, gone_at = now() where id = $1', [b]); check('the import may mark it again and set it aside', [iso((await at(b)).fell_at), (await at(b)).fell_before], [T, null]);
    const f66 = (s, n) => s.replace(/\r\n/g, '\n').match(new RegExp('create or replace function public\\.' + n + '[\\s\\S]*?end \\$\\$;'))[0];
    check('0069\'s undo is 0066\'s two functions and 0065\'s stamp word for word', [['mark_deal_fell', '0066_'], ['deal_back', '0066_'], ['deal_record_stamp', '0065_']].map(x => f66(UNDO69, x[0]) === f66(file(x[1]), x[0])), [true, true, true]);
  }
  { // the import's one write (0066)
    const pl = await place(), R = o => JSON.stringify(Object.assign({ source: 'nyc-progress', source_tab: 'save me', market: 'NYC', side: 'list', address: '1 Example St', unit: '1', property_name: null, kind: 'coop', sale_price: 1000000, shares: 350, closing_date: null, contract_date: '2026-11-03', terms: { a: 1 }, place_id: pl, building_id: null, source_hash: 'h1' }, o));
    const P = (...names) => JSON.stringify(names.map((x, i) => ({ role: 'purchaser', position: i + 1, name: x, firm: null, address: null, office: null, cell: null, home: null, fax: null, phone: null, email: null, ours: false })));
    const save = (d, v, r, p, who) => as(who || 'helper', 'select public.save_deal_record($1, $2, $3, $4) id', [d, v, r, p]).then(x => x[0].id, e => 'refused: ' + e.message.slice(0, 40));
    const whole = async d => { const r = (await sup('select source_tab, address, sale_price::text p, contract_date::text c, terms, place_id, source_hash h, version v, corrected_at, gone_at, fell_at from public.deal_records where id = $1', [d]))[0]; return JSON.stringify([r, (await sup('select name from public.deal_parties where deal_id = $1 order by position', [d])).map(x => x.name)]); };
    const d = await save(null, null, R(), P('Jo Buyer', 'Al Buyer'));
    check('a new record: every field, its people and its hash', JSON.parse(await whole(d)), [{ source_tab: 'save me', address: '1 Example St', p: '1000000', c: '2026-11-03', terms: { a: 1 }, place_id: pl, h: 'h1', v: 2, corrected_at: null, gone_at: null, fell_at: null }, ['Jo Buyer', 'Al Buyer']]);
    await sup('update public.deal_records set gone_at = now() where id = $1', [d]);
    await save(d, 3, R({ sale_price: null, contract_date: null, source_hash: 'h2' }), P('Kim New')); const two = await whole(d);
    check('changed: blanks are written as blanks, the people are replaced, and it is in its file again', JSON.parse(two), [{ source_tab: 'save me', address: '1 Example St', p: null, c: null, terms: { a: 1 }, place_id: pl, h: 'h2', v: 4, corrected_at: null, gone_at: null, fell_at: null }, ['Kim New']]);
    const no = async (...a) => [String(await save(...a)).slice(0, 7), await whole(d) === two];
    check('refused whole: an old version, another tab\'s title, a private number among the people, anyone but the desktop app', [await no(d, 3, R(), P('X')), await no(d, 4, R({ source_tab: 'another' }), P('X')), await no(d, 4, R(), P('X', '123-45-6789')), await no(d, 4, R(), P('X'), 'matthew'), await no(d, 4, R(), P('X'), 'admin'), await no(d, 4, R(), P('X'), 'agent'), await no(null, null, R(), P('X'))], Array(7).fill(['refused', true]));
    for (const col of ['fell_at', 'corrected_at']) { await sup('update public.deal_records set ' + col + ' = now() where id = $1', [d]); const was = await whole(d), v = JSON.parse(was)[0].v; check('refused whole once ' + col + ' is set', [String(await save(d, v, R(), P('X'))).slice(0, 7), await whole(d) === was], ['refused', true]); await sup('update public.deal_records set ' + col + ' = null where id = $1', [d]); }
    check('anon can\'t call it', await ok('anon', "select public.save_deal_record(null, null, '{}', '[]')"), false);
  }
  { // the importer and the owner's corrections
    const p = await place(), l = await listing(p, 'Live'), d = await sheet(p, { contract_date: '2026-11-03', fell_at: '2026-12-01T15:00:00Z', fell_from: l });
    await as('helper', "update public.deal_records set contract_date = '2026-12-20', source_tab = 'aside', gone_at = now() where id = $1", [d]);
    check('the import may change a marked record, and never takes the mark off', [await fell(d), (await rec(d)).fell_from === l], [true, true]);
    await as('matthew', 'update public.deal_records set sale_price = 5 where id = $1', [d]); check('the owner\'s own change of a record is still a correction', !!(await rec(d)).corrected_at, true);
    const g = await listing(await place(), 'Live'), e = await sheet(p, { fell_at: '2026-12-01', fell_from: g }); await sup('delete from public.properties where id = $1', [g]);
    check('a listing deleted leaves the deal fallen through', [await fell(e), (await rec(e)).fell_from], [true, null]);
  }
  { // Follow Up Boss lists
    const doors = [['FL one', 'FL', 'https://app.followupboss.com/2/people/list/1'], ['NYC one', 'NYC', 'https://app.followupboss.com/2/people/list/2']];
    for (const [i, x] of doors.entries()) await sup('insert into public.lead_doors (label, market, fub_list_url, sort) values ($1, $2, $3, $4)', x.concat(i + 1));
    const got = {}; for (const who of ['matthew', 'admin', 'opsnyc', 'opsfl', 'mktg', 'agent', 'helper']) got[who] = (await as(who, 'select fub_list_url u from public.lead_door_names()')).map(r => (r.u || '-').slice(-1)).join('');
    check('a list address: the owner and admins get all, an ops manager their own market\'s, everyone else none (the unnamed place has none)', got, { matthew: '-12', admin: '-12', opsnyc: '--2', opsfl: '-1-', mktg: '---', agent: '---', helper: '---' });
    check('a stranger and anon are refused', [await ok('stranger', 'select * from public.lead_door_names()'), await ok('anon', 'select * from public.lead_door_names()')], [false, false]);
  }
  check('nobody calls the mark itself', [await ok('matthew', 'select public.mark_deal_fell()'), await ok('anon', 'select public.mark_deal_fell()')], [false, false]);
  await db.exec(UNDO69); await db.exec(UNDO69); await db.exec(UNDO66); await db.exec(UNDO); await db.exec(UNDO);
  const left = async () => [(await sup("select count(*)::int n from information_schema.columns where table_name = 'deal_records' and column_name like 'fell%'"))[0].n, (await sup("select count(*)::int n from pg_proc where proname in ('mark_deal_fell', 'deal_back', 'save_deal_record')"))[0].n];
  const p = await place(), l = await listing(p, 'In contract'), d = await sheet(p); await to(l, 'Live');
  check('the undo, twice: nothing of it is left, a stage still saves, the owner\'s correction still stamps, an admin gets no address', [await left(), (await sup('select stage from public.properties where id = $1', [l]))[0].stage,
    !!(await as('matthew', 'update public.deal_records set sale_price = 1 where id = $1 returning corrected_at', [d]))[0].corrected_at, (await as('admin', 'select fub_list_url u from public.lead_door_names()')).filter(r => r.u).length], [[0, 0], 'Live', true, 0]);
  await db.exec(SQL); await db.exec(SQL); check('and the file goes on again, twice', await left(), [3, 3]);

  console.log(pass + ' passed, ' + failures.length + ' failed'); failures.forEach(f => console.log('FAIL ' + f)); process.exit(failures.length ? 1 : 0);
})().catch(e => { console.log('FAIL ' + e.stack); process.exit(1); });
