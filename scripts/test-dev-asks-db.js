/* New development changed in Asana from the workspace (supabase/migrations/*_dev_asks.sql and its undo), in a local Postgres with every migration on it.
   The rules and words are test-dev-asks.js, the pages test-dev-edit.js. Nothing live is read.   node scripts/test-dev-asks-db.js */
'use strict';
const fs = require('fs'), path = require('path'), { PGlite } = require('@electric-sql/pglite');
const D = require('../assets/js/dev-asks.js'), W = require('../assets/js/workspace-data.js');
const DIR = path.join(__dirname, '../supabase/migrations'), read = f => fs.readFileSync(f, 'utf8');
let pass = 0; const failures = [];
const check = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g); };

(async () => {
  const db = new PGlite(), id = {}; await db.exec(read(path.join(__dirname, 'test-locks-db.js')).match(/const STUBS = `([\s\S]*?)`;/)[1]);
  const PEOPLE = { matthew: ['owner'], helper: ['helper'], admin: ['admin'], opsnj: ['ops', ['NJ']], opsfl: ['ops', ['FL']], mktg: ['marketing'], agent: ['team', ['NJ']], site: ['site'] };
  for (const k of Object.keys(PEOPLE)) id[k] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [k + '@gvcrealestateteam.com'])).rows[0].id;
  const files = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort(); for (const f of files) await db.exec(read(path.join(DIR, f)));
  const file = files.find(f => /_dev_asks\.sql$/.test(f)), SQL = read(path.join(DIR, file)), UNDO = read(path.join(__dirname, '../supabase/undo/' + file.slice(0, 4) + '_undo.sql'));
  for (const k of Object.keys(PEOPLE)) await db.query("insert into public.members (user_id, name, initials, role, markets, active) values ($1, $2, 'XX', $3, $4, true) on conflict (user_id) do update set role = excluded.role, markets = excluded.markets, active = true", [id[k], k, PEOPLE[k][0], PEOPLE[k][1] || null]);
  const sup = async (q, a) => (await db.query(q, a || [])).rows;
  const as = async (who, q, a) => {
    await db.exec('begin; set local role ' + (who === 'anon' ? 'anon' : 'authenticated')); await db.query("select set_config('request.jwt.claim.sub', $1, true)", [id[who] || '']);
    try { const r = (await db.query(q, a || [])).rows; await db.exec('commit'); return r; } catch (e) { await db.exec('rollback'); throw e; }
  };
  const denied = e => e.message.replace(/^(permission denied|new row violates).*/s, 'denied');
  const ALL = D.switchWord({ dates: ['NJ', 'FL'], step: ['NJ', 'FL'], house: ['NJ'], line: ['NJ', 'FL'], newline: ['NJ', 'FL'] });
  const sw = (detail, ago) => sup("insert into public.sync_state (kind, checked_at, ok, detail) values ('dev-asks', now() - $2::interval, true, $1) on conflict (kind) do update set checked_at = excluded.checked_at, detail = excluded.detail", [detail, ago || '0 seconds']);
  await sw(ALL);
  const T = (gid, o) => Object.assign({ gid, name: 'Step ' + gid, parentGid: null, section: '3. Construction', completed: false }, o);
  let n = 0;
  const insert = async (t, r) => { const k = Object.keys(r); return (await sup('insert into public.' + t + ' (' + k.join() + ') values (' + k.map((_, i) => '$' + (i + 1)).join() + ') returning *', k.map(x => r[x])))[0]; };
  const dev = async (tasks, o) => { n++; return (await insert('dev_projects', Object.assign({ slug: 'd' + n, label: n + ' Sample St', market: 'NJ', asana_project_gid: 'p' + n, facts: JSON.stringify({ kind: 'sfh' }), schedule: JSON.stringify({ tasks }) }, o))).id; };
  const ask = (who, kind, d, g, v, s) => as(who, 'select public.ask_dev($1, $2, $3, $4, $5) r', [kind, d, g, v === undefined ? null : JSON.stringify(v), s === undefined ? null : JSON.stringify(s)]).then(r => r[0].r, denied);
  const ok = r => typeof r !== 'string', wipe = () => sup('delete from public.dev_asks'), DAY = { start: '2027-02-01', due: '2027-02-05' }, WAS = { start: null, due: '2027-01-05' };

  /* ---------- who ---------- */
  const got = {}; for (const w of Object.keys(PEOPLE).concat('anon')) got[w] = await ask(w, 'dates', await dev([T('w' + w)]), 'w' + w, DAY, WAS).then(r => (ok(r) ? true : r));
  check('the owner, an admin and that market\'s ops manager; nobody else', got, { matthew: true, helper: 'not allowed', admin: true, opsnj: true, opsfl: 'not your market', mktg: 'not allowed', agent: 'not allowed', site: 'not allowed', anon: 'denied' });
  await wipe();

  /* ---------- a step's dates ---------- */
  const d = await dev([T('a'), T('ph'), T('ph1', { parentGid: 'ph', section: null }), T('x', { completed: true }), T('blank', { name: ' ' }), T('ms', { milestone: true }), T('b')]);
  const a = await ask('opsnj', 'dates', d, 'a', DAY, WAS);
  check('the row it leaves', [a.kind, a.market, a.dev_project_id === d, a.task_gid, a.label, a.value, a.seen, a.status, a.asked_by, a.sent_at], ['dates', 'NJ', true, 'a', 'Step a', { due: '2027-02-05', start: '2027-02-01' }, { due: '2027-01-05', start: null }, 'waiting', 'opsnj', null]);
  check('again while it waits: busy', await ask('matthew', 'dates', d, 'a', DAY, WAS), 'busy');
  await sup("update public.dev_asks set asked_at = now() - interval '11 minutes'"); check('one stuck for ten minutes no longer counts', ok(await ask('matthew', 'dates', d, 'a', DAY, WAS)), true);
  check('a phase, a done step, no name, not there', [await ask('matthew', 'dates', d, 'ph', DAY, WAS), await ask('matthew', 'dates', d, 'x', DAY, WAS), await ask('matthew', 'dates', d, 'blank', DAY, WAS), await ask('matthew', 'dates', d, 'zz', DAY, WAS)], ['not this', 'not this', 'not this', 'not this']);
  check('a step inside a phase, dates cleared', ok(await ask('matthew', 'dates', d, 'ph1', { start: null, due: null }, WAS)), true);
  check('a milestone: a due date yes, a start no', [await ask('matthew', 'dates', d, 'ms', DAY, WAS), ok(await ask('matthew', 'dates', d, 'ms', { start: null, due: '2027-02-05' }, WAS))], ['bad value', true]);
  const YEAR = new Date().getUTCFullYear();
  const BAD = [{ start: null, due: '2027-02-31' }, { start: '2027-02-06', due: '2027-02-05' }, { start: '2027-02-01', due: null }, { start: null, due: '2009-12-31' }, { start: null, due: (YEAR + 11) + '-01-01' }, { due: 20270205 }, { due: '2027-02-05', who: 'x' }];
  const said = []; for (const v of BAD) said.push(await ask('matthew', 'dates', d, 'b', v, WAS)); check('bad dates', said, BAD.map(() => 'bad value'));
  check('the shared file refuses the same ones, and both allow the last day', [BAD.filter(v => !D.problem('dates', v)), D.problem('dates', { due: (YEAR + 10) + '-12-31' }), ok(await ask('matthew', 'dates', d, 'b', { due: (YEAR + 10) + '-12-31' }, WAS))], [[], null, true]);
  check('without what the person saw', await ask('matthew', 'dates', d, 'ph1', DAY), 'bad value');
  check('an archived development, one with no Asana project, none', [await ask('matthew', 'dates', await dev([T('q')], { archived_at: '2026-12-01' }), 'q', DAY, WAS), await ask('matthew', 'dates', await dev([T('q')], { asana_project_gid: null }), 'q', DAY, WAS), await ask('matthew', 'dates', null, 'q', DAY, WAS)], ['not this', 'not this', 'not this']);
  await wipe();

  /* ---------- a new step ---------- */
  const s = await ask('admin', 'step', d, null, { name: '  Order   tile ', parentGid: 'ph', due: '2027-02-05' });
  check('its row: name tidied, blanks left out', [s.label, s.value, s.task_gid], ['Order tile', { due: '2027-02-05', name: 'Order tile', parentGid: 'ph' }, null]);
  check('the same name again, in other capitals: busy', await ask('admin', 'step', d, null, { name: 'ORDER TILE', section: '3. Construction' }), 'busy');
  check('into a section', (await ask('admin', 'step', d, null, { name: 'Punch list', section: '3. Construction' })).value, { name: 'Punch list', section: '3. Construction' });
  const SB = [{ name: ' ', parentGid: 'ph' }, { name: 'x'.repeat(201), parentGid: 'ph' }, { name: 'y' }, { name: 'y', parentGid: 'ph', section: '3. Construction' }, { name: 'y', parentGid: 'ph', start: '2027-01-01' }];
  const sb = []; for (const v of SB) sb.push(await ask('admin', 'step', d, null, v)); check('a bad step, as the shared file has it', [sb, SB.filter(v => !D.problem('step', v))], [SB.map(() => 'bad value'), []]);
  check('under a step that is no phase, inside a phase, in a section that isn\'t there', [await ask('admin', 'step', d, null, { name: 'y', parentGid: 'a' }), await ask('admin', 'step', d, null, { name: 'y', parentGid: 'ph1' }), await ask('admin', 'step', d, null, { name: 'y', section: '9. Nowhere' })], ['not this', 'not this', 'not this']);
  await wipe();

  /* ---------- a house's own task ---------- */
  const h1 = await dev([], { label: 'Oak House', facts: JSON.stringify({ kind: 'sfh', homes: 1, address: '12 Oak St', town: 'Sampleton' }), asana_project_gid: null }), h = await ask('matthew', 'house', h1, null, { lot: null });
  check('one home: the address and town are the development\'s own', [h.value, h.label], [{ lot: null, town: 'Sampleton', address: '12 Oak St' }, '12 Oak St']);
  check('one home takes no lot, and an address sent by a page is refused', [await ask('matthew', 'house', h1, null, { lot: 1 }), await ask('matthew', 'house', h1, null, { lot: null, address: '1 Elm St' })], ['not this', 'bad value']);
  const h2 = await dev([], { label: '14 Oak St', facts: JSON.stringify({ kind: 'sfh', homes: 2 }) });
  check('two homes: each its own, and neither without a lot', [(await ask('matthew', 'house', h2, null, { lot: 2 })).label, await ask('matthew', 'house', h2, null, { lot: 2 }), (await ask('matthew', 'house', h2, null, { lot: 1 })).label, await ask('matthew', 'house', h2, null, { lot: null }), await ask('matthew', 'house', h2, null, { lot: 3 })],
    ['14 Oak St (House 2)', 'busy', '14 Oak St (House 1)', 'not this', 'bad value']);
  await wipe();
  const home = (o, core) => { n++; return insert('properties', Object.assign({ slug: 'h' + n, label: 'H' + n, market: 'NJ', stage: 'Prep', side: 'list', kind: 'sale', core: JSON.stringify(core || {}) }, o)); };
  const lots = async x => [ok(await ask('matthew', 'house', x, null, { lot: 1 })), ok(await ask('matthew', 'house', x, null, { lot: 2 }))];
  await home({ dev_project_id: h2 }, { unit: 'House 2' }); check('a lot with its listing already: the other one only', await lots(h2), [true, false]); await wipe();
  const own = await home({}, {}); const h3 = await dev([], { label: '16 Oak St', facts: JSON.stringify({ kind: 'sfh', homes: 2 }), house_listing_id: own.id });
  check('the house listing is house 1, whatever its unit', await lots(h3), [false, true]); await wipe();
  await home({ dev_project_id: h1, side: 'buy' }); await home({ dev_project_id: h1, stage: 'Archived' }); check('a purchase and an archived listing don\'t count', ok(await ask('matthew', 'house', h1, null, { lot: null })), true); await wipe();
  await home({ dev_project_id: h1, stage: 'Sold' }); check('one home with a listing in any other stage', await ask('matthew', 'house', h1, null, { lot: null }), 'not this');
  const no = o => dev([], o).then(x => ask('matthew', 'house', x, null, { lot: null }));
  check('a building, a kind nobody set, Florida, a name with no number, an archived one', [await no({ facts: JSON.stringify({ kind: 'multi' }) }), await no({ facts: '{}' }), await no({ market: 'FL' }), await no({ label: 'Oak House' }), await no({ archived_at: '2026-12-01' })], ['not this', 'not this', 'switched off', 'not this', 'not this']);
  const same = [];
  for (const slug of Object.keys(W.HOMES)) { const have = (await sup('select id from public.dev_projects where slug = $1', [slug]))[0]; if (have) await sup('delete from public.dev_projects where id = $1', [have.id]);
    const x = await dev([], { slug, label: '9 ' + slug }), one = ok(await ask('matthew', 'house', x, null, { lot: null })); await wipe(); if (one !== (W.HOMES[slug] === 1)) same.push(slug); }
  check('the houses from before the form: as many homes here as the pages say', same, []);
  await wipe();

  /* ---------- the pipeline ---------- */
  await sup("delete from public.dev_pipeline");
  const line = (g, o) => insert('dev_pipeline', Object.assign({ asana_gid: g, name: 'Line ' + g, state: 'FL', section: 'Imminent' }, o));
  await line('l1'); await line('l2', { state: null }); await line('l3', { gone_at: '2026-12-01' }); await line('l4', { state: 'NJ' });
  const l = await ask('opsfl', 'line', null, 'l1', { section: 'Active', units: 12 }, { section: 'Imminent', units: null, est: null });
  check('a line: only the keys that change are compared', [l.market, l.label, l.value, l.seen], ['FL', 'Line l1', { units: 12, section: 'Active' }, { units: null, section: 'Imminent' }]);
  check('another market\'s, one with no state, one that is gone, none', [await ask('opsfl', 'line', null, 'l4', { units: 2 }, { units: 1 }), await ask('matthew', 'line', null, 'l2', { units: 2 }, { units: 1 }), await ask('matthew', 'line', null, 'l3', { units: 2 }, { units: 1 }), await ask('matthew', 'line', null, 'zz', { units: 2 }, { units: 1 })], ['not your market', 'not this', 'not this', 'not this']);
  const LB = [{}, { section: 'Leads' }, { units: 0 }, { units: 1.5 }, { units: 2001 }, { units: '5' }, { est: '2027-13-01' }, { sellout: 1 }], lb = []; for (const v of LB) lb.push(await ask('matthew', 'line', null, 'l4', v, { section: null, units: null, est: null }));
  check('a bad line, as the shared file has it', [lb, LB.filter(v => !D.problem('line', v))], [LB.map(() => 'bad value'), []]);
  check('a key changed without what was seen', await ask('matthew', 'line', null, 'l4', { units: 2 }, { est: null }), 'bad value');
  const nl = await ask('opsfl', 'newline', null, null, { name: ' The  Sample ', state: 'FL', town: 'Sampleton', section: 'Imminent' });
  check('a new line', [nl.label, nl.market, nl.value], ['The Sample', 'FL', { name: 'The Sample', town: 'Sampleton', state: 'FL', section: 'Imminent' }]);
  check('twice; another market; no section; New York', [await ask('matthew', 'newline', null, null, { name: 'the sample', state: 'FL', section: 'Imminent' }), await ask('opsfl', 'newline', null, null, { name: 'B', state: 'NJ', section: 'Imminent' }), await ask('matthew', 'newline', null, null, { name: 'B', state: 'NJ' }), await ask('matthew', 'newline', null, null, { name: 'B', state: 'NYC', section: 'Imminent' })], ['busy', 'not your market', 'bad value', 'bad value']);
  const inTown = town => ask('matthew', 'newline', null, null, { name: 'The Sample', state: 'FL', town, section: 'Imminent' });   // one in Sampleton waits
  check('the same name in another town is another place; the same town, however typed, or no town, is not', [await inTown(' SAMPLETON '), await inTown(''), ok(await inTown('Otherton')), await inTown('otherton')], ['busy', 'busy', true, 'busy']);
  const secs = []; for (const x of D.SECTIONS) { await wipe(); if (!ok(await ask('matthew', 'line', null, 'l4', { section: x }, { section: null }))) secs.push(x); } check('every section of the shared file', secs, []);
  check('a kind nobody knows', await ask('matthew', 'price', d, 'a', {}, {}), 'bad value');
  await wipe();

  /* ---------- the switch, the hour, who reads ---------- */
  await sw('on:dates:FL,step:NJ'); check('off for this kind here', await ask('matthew', 'dates', d, 'a', DAY, WAS), 'switched off');
  await sw('off'); check('off', await ask('matthew', 'dates', d, 'a', DAY, WAS), 'switched off');
  await sw(ALL, '16 minutes'); check('not heard from for 15 minutes', await ask('matthew', 'dates', d, 'a', DAY, WAS), 'switched off'); await sw(ALL);
  const many = await dev(Array.from({ length: 21 }, (_, i) => T('m' + i))); let last; for (let i = 0; i < 21; i++) { last = await ask('admin', 'dates', many, 'm' + i, DAY, WAS); if (i === 19) check('the twentieth goes', ok(last), true); } check('twenty an hour for one person', last, 'too many');
  await wipe(); await ask('matthew', 'dates', d, 'a', DAY, WAS); await ask('matthew', 'line', null, 'l1', { units: 3 }, { units: null });
  const sees = {}; for (const w of Object.keys(PEOPLE).concat('anon')) sees[w] = await as(w, 'select market from public.dev_asks order by market').then(r => r.map(x => x.market).join(), denied);
  check('who reads the rows', sees, { matthew: 'FL,NJ', helper: 'FL,NJ', admin: 'FL,NJ', opsnj: 'NJ', opsfl: 'FL', mktg: '', agent: '', site: '', anon: 'denied' });
  const upd = {}; for (const w of ['matthew', 'opsnj', 'agent', 'helper']) upd[w] = (await as(w, "update public.dev_asks set error = 'x' returning id")).length;
  check('only the desktop app works them', upd, { matthew: 0, opsnj: 0, agent: 0, helper: 2 });
  check('nobody adds or deletes one by hand', [await as('matthew', "insert into public.dev_asks (kind, market, label, value, asked_by) values ('dates', 'NJ', 'x', '{}', 'x')").then(() => true, denied), await as('helper', 'delete from public.dev_asks').then(() => true, denied)], ['denied', 'denied']);
  check('the date reader is nobody\'s to call', await as('matthew', "select public.dev_ask_day('\"2027-01-01\"')").then(() => true, denied), 'denied');

  /* ---------- the app's one look, and the way back ---------- */
  const look = async () => (await as('helper', 'select public.helper_look() r'))[0].r.devs, looks = [];
  for (const st of ['waiting', 'working', 'done', 'failed']) { await sup('update public.dev_asks set status = $1', [st]); looks.push(await look()); }
  await wipe(); looks.push(await look()); check('the look says yes while one waits or is half done', looks, [true, true, false, false, false]);
  check('and answers nobody else', (await as('matthew', 'select public.helper_look() r'))[0].r, null);
  const left = async () => [(await sup("select count(*)::int n from information_schema.tables where table_name = 'dev_asks'"))[0].n, (await sup("select count(*)::int n from pg_proc where proname in ('ask_dev', 'dev_ask_day')"))[0].n, (await sup("select count(*)::int n from public.sync_state where kind = 'dev-asks'"))[0].n];
  const body = async () => (await sup("select prosrc from pg_proc where proname = 'helper_look'"))[0].prosrc.replace(/\r/g, '');
  const src = async () => (await sup("select prosrc from pg_proc where proname = 'ask_dev'"))[0].prosrc.replace(/\r/g, ''), T81 = files.find(f => /_dev_ask_town\.sql$/.test(f)), U81 = read(path.join(__dirname, '../supabase/undo/' + T81.slice(0, 4) + '_undo.sql'));
  await db.exec(read(path.join(DIR, T81)));   // on its own: 0099 has the newest ask_dev (test-dev-seen-db.js)
  const withTown = await src(); await db.exec(U81); await db.exec(U81); const without = await src(); await db.exec(SQL); check('the town\'s undo puts back the first one, word for word', [without === await src(), without === withTown], [true, false]);
  await db.exec(read(path.join(DIR, T81))); await db.exec(read(path.join(DIR, T81))); check('...and it goes on again, twice', await src() === withTown, true);
  await db.exec(UNDO); await db.exec(UNDO); const undone = await body(); check('the undo, twice', [await left(), await look()], [[0, 0, 0], false]);
  await db.exec(read(path.join(DIR, files.find(f => f.startsWith('0064_'))))); check('...and the look is 0064\'s again', undone === await body(), true);
  await db.exec(SQL); await db.exec(SQL); check('the file goes on again, twice', await left(), [1, 2, 0]);

  console.log(pass + ' passed, ' + failures.length + ' failed'); failures.forEach(x => console.log('FAIL ' + x)); process.exit(failures.length ? 1 : 0);
})().catch(e => { console.log('FAIL ' + e.stack); process.exit(1); });
