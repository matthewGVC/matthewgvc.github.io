/* node scripts/test-pipeline.js: the daily ND Pipeline read (helper/pipeline.js, allow.js keepPipelineTask; stage R1).
   No request leaves this test: Asana is helper/asana/client.js's own client on a stand-in network, the database is a
   fake held in memory. Every line, town and company here is made up (the repo is public): no real pipeline line. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const P = require('../helper/pipeline.js');
const { createAsana } = require('../helper/asana/client.js');
const { DEFAULTS } = require('../helper/config.js');

let pass = 0, fail = 0;
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log(name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); } };
const home = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-pipe-'));
const NOW = Date.parse('2026-12-18T09:30:00Z');             // 04:30 on 18 Dec in New York
const cfg = { asana: { pipeline: DEFAULTS.asana.pipeline, pipelineFields: DEFAULTS.asana.pipelineFields } };
const F = cfg.asana.pipelineFields, PROJECT = cfg.asana.pipeline;
const SECRETS = ['987654', '555-0199', 'Pat Madeup', 'SECRETNOTE', 'secret-site.example'];

/* ---- made-up lines, in made-up sections ---- */
const SECTIONS = ['Imminent', 'DD/Approvals', 'Pause', 'Closed', 'Graveyard'];
const STATES = ['New Jersey', 'Florida', 'New York', 'Colorado', 'Multiple', null];
function task(i, extra) {
  const e = extra || {};
  return Object.assign({
    gid: 'g' + i, name: 'Made Up Line ' + i, completed: i % 7 === 0, modified_at: '2026-12-0' + (1 + i % 9) + 'T10:00:00.000Z', start_on: '2027-01-01', due_on: '2027-02-01',
    notes: 'SECRETNOTE', assignee: { name: 'Pat Madeup' },
    memberships: [{ project: { gid: PROJECT }, section: { name: SECTIONS[i % SECTIONS.length] } }],
    custom_fields: [
      { gid: F.town, name: '📍 City/Hood', display_value: 'Madeup Town ' + i },
      { gid: F.state, name: '📍 State', enum_value: STATES[i % STATES.length] ? { name: STATES[i % STATES.length] } : null },
      { gid: F.units, name: '# of Units', number_value: 4 + i },
      { gid: F.company, name: 'Development Company', display_value: 'Made Up Homes ' + i },
      { gid: F.estListing, name: '🗓️ Est. Listing Date', date_value: { date: '2027-01-15' } },
      { gid: F.listing, name: '🗓️ Listing Date', date_value: null },
      { gid: 'x1', name: 'Low Price', number_value: 987654 }, { gid: 'x2', name: 'Phone Number', display_value: '555-0199' },
      { gid: 'side', name: 'Deal Side', display_value: i % 2 ? 'List Side' : null },
      { gid: 'x3', name: 'Developer', display_value: 'Pat Madeup' }, { gid: 'x4', name: 'Website', display_value: 'https://secret-site.example' }
    ]
  }, e);
}
const withField = (t, gid, v) => Object.assign({}, t, { custom_fields: t.custom_fields.map(f => (f.gid === gid ? Object.assign({ gid, name: f.name }, v) : f)) });
const thirtyEight = () => Array.from({ length: 38 }, (_, i) => task(i + 1));

/* ---- the stand-in network: the sections, and the tasks in pages of up to 100 ---- */
function network(taskPages, sectionPages, one) {   // one: { gid: status | [project gids] } for a task asked for by itself; not named = deleted
  const log = [];
  const fetch = async url => {
    const u = new URL(url); log.push(u.pathname + u.search);
    const send = body => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => body });
    if (u.pathname.endsWith('/sections')) {
      const k = Number(u.searchParams.get('offset') || 0), more = k + 1 < (sectionPages || 1);
      return send({ data: SECTIONS.map((n, i) => ({ gid: 's' + k + '-' + i, name: n })), next_page: more ? { offset: String(k + 1) } : null });
    }
    const m = u.pathname.match(/\/tasks\/([^/]+)$/);
    if (m) {
      const a = (one || {})[m[1]], status = a === undefined ? 404 : typeof a === 'number' ? a : 200;
      return { ok: status === 200, status, headers: { get: () => null }, json: async () => ({ data: { gid: m[1], memberships: status === 200 ? a.map(p => ({ project: { gid: p } })) : [] } }) };
    }
    const n = Number(u.searchParams.get('offset') || 0);
    return send({ data: taskPages[n], next_page: n + 1 < taskPages.length ? { offset: String(n + 1) } : null });
  };
  return { log, asana: createAsana({ asanaToken: 'tok-test-secret' }, { fetch }) };
}

/* ---- a fake database ---- */
function fakeDb(o) {
  o = o || {};
  const T = { properties: (o.props || []).map(r => Object.assign({}, r)), dev_projects: (o.devs || []).map(d => Object.assign({}, d)), dev_pipeline: (o.rows || []).map(r => Object.assign({}, r)) };
  const writes = [], asked = [];
  return { T, writes, asked,
    select: async (t, m, cols, q) => (asked.push({ t, cols, where: q && q.where }), T[t] || []).map(r => Object.assign({}, r)),
    upsert: async (t, rows, key) => {
      if (o.failWrite) throw Object.assign(new Error('boom'), { status: 500 });
      writes.push({ t, rows: JSON.parse(JSON.stringify(rows)), key });
      rows.forEach(r => { const at = T[t].findIndex(x => x[key] === r[key]); if (at === -1) T[t].push(Object.assign({}, r)); else Object.assign(T[t][at], r); });
      return rows;
    },
    update: async (t, match, patch) => { writes.push({ t, match, patch }); T[t].forEach(r => { if (Object.keys(match).every(k => r[k] === match[k])) Object.assign(r, patch); }); return []; } };
}
const go = (db, net, extra) => P.run(Object.assign({ client: db, asana: net.asana, cfg, home: home(), now: NOW, log: () => {} }, extra));

(async () => {
  /* sections and 38 tasks land, one row each, in one upsert; the requests are GETs, three at most */
  {
    const db = fakeDb(), net = network([thirtyEight()]), lines = [];
    const r = await go(db, net, { log: m => lines.push(m) });
    check('38 lines and 5 sections: saved', [r.ok, r.saved, r.sections], [true, 38, 5]);
    check('one upsert of 38 rows on asana_gid, nothing else written', [db.writes.length, db.writes[0].t, db.writes[0].key, db.T.dev_pipeline.length], [1, 'dev_pipeline', 'asana_gid', 38]);
    check('two requests: the sections, then the tasks, asked for with the pipeline fields', [net.log.length, /\/projects\/1209197618877705\/sections/.test(net.log[0]), /\/projects\/1209197618877705\/tasks/.test(net.log[1])], [2, true, true]);
    const a = db.T.dev_pipeline.find(x => x.asana_gid === 'g1');
    check('a row, as kept', a, { asana_gid: 'g1', name: 'Made Up Line 1', section: 'DD/Approvals', town: 'Madeup Town 1', state: 'FL', units: 5, company: 'Made Up Homes 1',
      window_start: '2027-01-01', window_end: '2027-02-01', est_listing: '2027-01-15', listing_date: null, done: false, touched_at: '2026-12-02T10:00:00.000Z',
      read_at: '2026-12-18T09:30:00.000Z', dev_project_id: null, lot: null, gone_at: null });
    check('one plain line goes to the log', lines, ['pipeline 2026-12-18: saved 38 lines from 5 sections']);
    const dump = JSON.stringify(db.writes) + lines.join();
    SECRETS.concat(['tok-test-secret']).forEach(w => check('nothing forbidden reaches the database or the log: ' + w, dump.indexOf(w) === -1, true));
    check('every row has the same columns (one upsert, no column left to null by accident)', new Set(db.writes[0].rows.map(x => Object.keys(x).join())).size, 1);
  }

  /* a buyer's or a tenant's deal: its title can be a client's name, so it is never stored, and a line that becomes one is emptied */
  {
    const side = (i, v, x) => withField(task(i, Object.assign({ name: 'Casey Madeup' }, x)), 'side', { display_value: v }), h = home(), lines = [];
    const db = fakeDb({}), one = [task(1), task(2, { name: 'Sample Court' }), side(3, 'Buy Side'), side(4, ' tenant '), side(5, 'Something new')];
    let r = await go(db, network([one]), { home: h, log: m => lines.push(m) });
    check('only our own lines are saved; one with no Deal Side is still ours', [r.ok, db.T.dev_pipeline.map(x => x.asana_gid)], [true, ['g1', 'g2']]);
    check('the client is nowhere, the log included', /Casey/.test(JSON.stringify(db.writes) + lines.join()), false);
    check('the log counts them', lines, ['pipeline 2026-12-18: saved 2 lines from 5 sections, 3 left out as a client\'s deal']);
    db.T.dev_pipeline.find(x => x.asana_gid === 'g2').touched_at = new Date(NOW + 2 * 86400e3).toISOString();   // somebody changed it from New Dev since: it is emptied all the same
    const net = network([[task(1), side(2, 'Buy Side')]]); r = await go(db, net, { home: h, now: NOW + 86400e3 });
    const was = db.T.dev_pipeline.find(x => x.asana_gid === 'g2');
    check('a line that becomes one: gone, and its name, town, company and dates with it', [was.gone_at, ['name', 'section', 'town', 'state', 'units', 'company', 'window_start', 'window_end', 'est_listing', 'listing_date', 'dev_project_id', 'lot'].filter(k => was[k] !== null)], ['2026-12-19T09:30:00.000Z', []]);
    check('...Asana isn\'t asked about it, as it is there', net.log.length, 2);
    const n = db.writes.length; await go(db, network([[task(1), side(2, 'Buy Side')]]), { home: h, now: NOW + 2 * 86400e3 }); check('...emptied once', db.writes.slice(n).filter(w => w.match).length, 0);
    was.touched_at = null; await go(db, network([[task(1), task(2, { name: 'Sample Court' })]]), { home: h, now: NOW + 3 * 86400e3 }); check('...ours again: it is back', [db.T.dev_pipeline.find(x => x.asana_gid === 'g2').name, db.T.dev_pipeline.find(x => x.asana_gid === 'g2').gone_at], ['Sample Court', null]);
    const own = fakeDb(); own.T.buy_side_answers = [{ task_gid: 'g3', ours: true }, { task_gid: 'g4', ours: false }]; await go(own, network([one])); check('one ops or an admin said is our own purchase stays', own.T.dev_pipeline.map(x => x.asana_gid), ['g1', 'g2', 'g3']);
    { const shut = fakeDb(), was = shut.select; shut.select = async (t, ...x) => { if (t === 'buy_side_answers') throw new Error('refused'); return was.call(shut, t, ...x); }; r = await go(shut, network([one])); check('the answers can\'t be read: nothing is saved or emptied', [r.ok, shut.writes.length], [false, 0]); }
    const only = fakeDb(); check('a list of clients alone: nothing saved, nothing broken', [(await go(only, network([[side(3, 'Tenant')]]))).ok, only.writes.length], [true, 0]);
    const blind = fakeDb(), l2 = [], none = t => Object.assign({}, t, { custom_fields: t.custom_fields.filter(f => f.gid !== 'side') }); await go(blind, network([[none(task(1)), none(task(2))]]), { log: m => l2.push(m) });
    check('no Deal Side field at all: nobody can tell, so nothing is saved', [blind.writes.length, l2], [0, ['pipeline 2026-12-18: not read (its Deal Side field is not there)']]);
  }

  /* a read past maxPages stops and writes nothing */
  {
    const page = n => Array.from({ length: 100 }, (_, i) => task(n * 100 + i));
    const db = fakeDb(), net = network([page(0), page(1), page(2), page(3)]), lines = [], h = home();
    const r = await go(db, net, { home: h, log: m => lines.push(m) });
    check('four pages: not read, nothing written', [r.ok, db.writes.length, net.log.length], [false, 0, 4]);
    check('the log says why, in plain words', lines, ['pipeline 2026-12-18: not read (Asana sent more than 3 pages)']);
    check('the day is spent: a second run the same day makes no request', [(await go(db, net, { home: h })).skipped, net.log.length], ['Already read today.', 4]);
    check('three pages is within the cap', (await go(fakeDb(), network([page(0), page(1), page(2)]))).saved, 300);
  }

  /* one run a New York day; a hand run ignores the run file, never the caps */
  {
    const db = fakeDb(), net = network([thirtyEight()]), h = home();
    await go(db, net, { home: h });
    const again = await go(db, net, { home: h, now: NOW + 3600e3 });
    check('a second run the same day does nothing', [again.skipped, net.log.length, db.writes.length], ['Already read today.', 2, 1]);
    check('the run file holds the day', JSON.parse(fs.readFileSync(path.join(h, 'pipeline-run.json'), 'utf8')), { day: '2026-12-18' });
    check('a late-evening run is still that New York day (03:00 UTC on the 19th is 22:00 on the 18th)', (await go(db, net, { home: h, now: Date.parse('2026-12-19T03:00:00Z') })).skipped, 'Already read today.');
    check('the next New York day reads again', (await go(db, net, { home: h, now: NOW + 86400e3 })).saved, 38);
    check('a hand run reads again the same day', (await go(db, net, { home: h, now: NOW + 86400e3 + 3600e3, force: true })).saved, 38);
    const pages = [Array.from({ length: 100 }, (_, i) => task(i)), Array.from({ length: 100 }, (_, i) => task(100 + i)), Array.from({ length: 100 }, (_, i) => task(200 + i)), [task(300)]];
    const hand = await go(fakeDb(), network(pages), { force: true });
    check('a hand run still stops at the page cap', hand.ok, false);
    const bad = home(); fs.writeFileSync(path.join(bad, 'pipeline-run.json'), '{not json');
    const net2 = network([thirtyEight()]);
    check('a damaged run file counts as already run, and is rewritten', [(await go(fakeDb(), net2, { home: bad })).ok, net2.log.length, JSON.parse(fs.readFileSync(path.join(bad, 'pipeline-run.json'), 'utf8'))], [false, 0, { day: '2026-12-18' }]);
    const net3 = network([thirtyEight()]), noFile = home();
    fs.mkdirSync(path.join(noFile, 'pipeline-run.json'));   // cannot be written
    check('a run file that cannot be written means no request', [(await go(fakeDb(), net3, { home: noFile })).ok, net3.log.length], [false, 0]);
  }

  /* the sections read is capped at three pages too */
  {
    const db = fakeDb(), lines = [], net = network([[task(1)]], 4);
    const r = await go(db, net, { log: m => lines.push(m) });
    check('four pages of sections: not read, nothing written, no task request', [r.ok, db.writes.length, net.log.length, lines.length], [false, 0, 3, 1]);
    check('three pages of sections is within the cap', (await go(fakeDb(), network([[task(1)]], 3))).ok, true);
  }

  /* a text field is one plain string: a multi-select joins with ", ", a number or anything else is null */
  {
    const db = fakeDb();
    const t = [withField(withField(task(1), F.town, { multi_enum_values: [{ name: 'Madeup Town A' }, { name: 'Madeup Town B' }] }), F.company, { number_value: 7 }),
      withField(withField(task(2), F.town, { number_value: 12 }), F.company, { multi_enum_values: [{ name: 'Made Up Homes' }] })];
    await go(db, network([t]));
    const by = g => db.T.dev_pipeline.find(x => x.asana_gid === g);
    check('town and company are plain strings: a list joined, a number null', [by('g1').town, by('g1').company, by('g2').town, by('g2').company], ['Madeup Town A, Madeup Town B', null, null, 'Made Up Homes']);
  }

  /* a line changed from New Dev while the read was running is newer than what the read holds: it stands */
  {
    const at = s => new Date(NOW + s * 1000).toISOString(), row = (g, t) => ({ asana_gid: g, name: 'Kept', section: 'Active', units: 9, touched_at: t, gone_at: null });
    const db = fakeDb({ rows: [row('g1', at(5)), row('g2', at(-5))] }); await go(db, network([thirtyEight()]));
    const now = g => db.T.dev_pipeline.find(x => x.asana_gid === g);
    check('changed since the read began: left as it is; changed before: read again', [now('g1').name, now('g1').units, now('g1').gone_at, now('g2').name !== 'Kept', db.T.dev_pipeline.length], ['Kept', 9, null, true, 38]);
  }

  /* ...and one saved after the read had already looked at our own rows (s15) */
  {
    const row = { asana_gid: 'g1', name: 'Kept', section: 'Active', units: 9, touched_at: new Date(NOW - 5000).toISOString(), gone_at: null }, db = fakeDb({ rows: [row] }), was = db.select; let looked = false;
    db.select = async (t, ...a) => { if (t === 'buy_side_answers' && !looked) { looked = true; db.T.dev_pipeline.find(x => x.asana_gid === 'g1').touched_at = new Date(NOW + 9000).toISOString(); } return was.call(db, t, ...a); };
    await go(db, network([thirtyEight()])); const now = db.T.dev_pipeline.find(x => x.asana_gid === 'g1');
    check('changed in the seconds the read itself takes: it stands too', [looked, now.name, now.units], [true, 'Kept', 9]);
  }

  /* a missing task gets gone_at; a returning one loses it; nothing is deleted */
  {
    const db = fakeDb(), h = home();
    await go(db, network([thirtyEight()]), { home: h });
    const day2 = thirtyEight().filter(t => t.gid !== 'g5');
    await go(db, network([day2]), { home: h, now: NOW + 86400e3 });
    const gone = db.T.dev_pipeline.find(x => x.asana_gid === 'g5');
    check('the missing line has gone_at, the others do not', [gone.gone_at, db.T.dev_pipeline.filter(x => x.gone_at).length, db.T.dev_pipeline.length], ['2026-12-19T09:30:00.000Z', 1, 38]);
    await go(db, network([day2]), { home: h, now: NOW + 2 * 86400e3 });
    check('still missing: gone_at keeps the first day it went', db.T.dev_pipeline.find(x => x.asana_gid === 'g5').gone_at, '2026-12-19T09:30:00.000Z');
    await go(db, network([thirtyEight()]), { home: h, now: NOW + 3 * 86400e3 });
    check('it returns: gone_at is cleared', [db.T.dev_pipeline.find(x => x.asana_gid === 'g5').gone_at, db.T.dev_pipeline.length], [null, 38]);
  }

  /* a line that did not come back is asked about: gone only when deleted or out of the pipeline project (D167) */
  {
    const db = fakeDb(), h = home(), lines = [];
    await go(db, network([thirtyEight()]), { home: h });
    const left = ['g1', 'g2', 'g3', 'g4', 'g5'], net = network([thirtyEight().filter(t => left.indexOf(t.gid) === -1)], 1, { g2: ['999'], g3: 403, g4: [PROJECT, '999'], g5: 400 });
    const r = await go(db, net, { home: h, now: NOW + 86400e3, log: m => lines.push(m) });
    check('deleted, moved out and out of sight are gone; still there and no clear answer are not', left.map(g => !!db.T.dev_pipeline.find(x => x.asana_gid === g).gone_at), [true, true, true, false, false]);
    check('five questions, each for the project ids only', net.log.slice(2).map(x => x.split('/').pop()), left.map(g => g + '?opt_fields=memberships.project.gid'));
    check('the log counts them', [r.gone, lines], [3, ['pipeline 2026-12-19: saved 33 lines from 5 sections, 3 gone from Asana, 2 missing but not gone']]);
    const w = db.writes.length, l2 = [], none = await go(db, network([[]]), { home: h, now: NOW + 2 * 86400e3, log: m => l2.push(m) });
    check('an empty answer saves nothing, marks nothing and says so', [none.ok, db.writes.length - w, l2], [false, 0, ['pipeline 2026-12-20: not read (Asana sent no lines)']]);
  }
  {
    const many = Array.from({ length: 60 }, (_, i) => ({ asana_gid: 'old' + i, gone_at: null })), db = fakeDb({ rows: many }), net = network([[task(1)]]);
    await go(db, net);
    check('at most 40 questions a day', [net.log.length - 2, db.T.dev_pipeline.filter(x => x.gone_at).length], [40, 40]);
  }

  /* a line marked "[Duplicate]" is saved as gone, so the board never draws a home twice; without the word it is back (D167) */
  {
    const db = fakeDb(), h = home(), at = g => db.T.dev_pipeline.find(x => x.asana_gid === g).gone_at, dup = [task(1), task(2, { name: 'Made Up Line 1 [duplicate]' })];
    await go(db, network([dup]), { home: h });
    check('a duplicate is saved as gone', [at('g1'), at('g2')], [null, '2026-12-18T09:30:00.000Z']);
    await go(db, network([dup]), { home: h, now: NOW + 86400e3 });
    check('and keeps the first day', at('g2'), '2026-12-18T09:30:00.000Z');
    await go(db, network([[task(1), task(2)]]), { home: h, now: NOW + 2 * 86400e3 });
    check('the word off: it is back', at('g2'), null);
  }

  /* a future Listing Date is not stored; a past one is */
  {
    const db = fakeDb();
    const t = [withField(task(1), F.listing, { date_value: { date: '2027-03-01' } }), withField(task(2), F.listing, { date_value: { date: '2026-10-05' } }), withField(task(3), F.listing, { date_value: { date: '2026-12-18' } })];
    await go(db, network([t]));
    const by = g => db.T.dev_pipeline.find(x => x.asana_gid === g);
    check('listing_date: a future date is null, a past one stored, today is not yet past', [by('g1').listing_date, by('g2').listing_date, by('g3').listing_date], [null, '2026-10-05', null]);
  }

  /* state: the link wins, a full name is mapped, Colorado and the rest are null; links never fuzzy */
  {
    const devs = [{ id: 'dev-a', slug: 'made-up-a', market: 'NJ' }, { id: 'dev-b', slug: 'made-up-b', market: 'FL' }];
    const links = { g1: { slug: 'made-up-a', lot: '1' }, g2: { slug: 'made-up-a', lot: 2 }, g3: { slug: 'no-such-dev', lot: '1' }, G4: { slug: 'made-up-b', lot: '1' }, 'Made Up Line 5': { slug: 'made-up-a', lot: '1' } };
    const t = [task(1), task(2), task(3), task(4), task(5), task(6), task(7), task(8)];
    t[0] = withField(t[0], F.state, { enum_value: { name: 'New York' } });     // the link wins over its own State
    const db = fakeDb({ devs });
    await go(db, network([t]), { links });
    const by = g => db.T.dev_pipeline.find(x => x.asana_gid === g);
    check('a linked line takes its development, its lot and its market, whatever its State says', [by('g1').dev_project_id, by('g1').lot, by('g1').state], ['dev-a', '1', 'NJ']);
    check('a link is by gid, never by name: a map keyed by the line\'s name links nothing', [by('g5').dev_project_id, by('g5').lot], [null, null]);
    check('a numeric lot is stored as text', by('g2').lot, '2');
    check('a link to a development the workspace has not got stays unlinked (its State is Colorado: null)', [by('g3').dev_project_id, by('g3').lot, by('g3').state], [null, null, null]);
    check('a gid that only nearly matches is not linked', [by('g4').dev_project_id, by('g4').lot], [null, null]);
    check('full names map to markets (New Jersey, Florida, New York); Multiple and a blank are null', [by('g6').state, by('g7').state, by('g8').state, by('g4').state, by('g5').state], ['NJ', 'FL', 'NYC', null, null]);
    check('with no links given and no map file, nothing is linked', (await (async () => { const d = fakeDb({ devs }); await go(d, network([[task(1)]])); return d.T.dev_pipeline[0].dev_project_id; })()), null);
  }

  /* a home's own listing task moved into ND Pipeline (D169): linked by its id, never by its name */
  {
    const devs = [{ id: 'dU', slug: '7-made-up-rd', market: 'NJ' }];
    const props = [{ asana_gid: 'g1', dev_project_id: 'dU', unit: 'House 2' }, { asana_gid: 'g2', dev_project_id: 'dU', unit: '1' }, { asana_gid: 'g3', dev_project_id: 'dU', unit: null }, { asana_gid: 'g4', dev_project_id: null, unit: '2' }];
    const db = fakeDb({ devs, props }), of = g => { const r = db.T.dev_pipeline.find(x => x.asana_gid === g); return [r.dev_project_id, r.lot, r.state]; };
    await go(db, network([thirtyEight()]), { links: { g5: { slug: '7-made-up-rd', lot: '1' } } });
    check('a line with a home\'s own task id joins its development; the lot is the number only', ['g1', 'g2', 'g3'].map(of), [['dU', '2', 'NJ'], ['dU', '1', 'NJ'], ['dU', null, 'NJ']]);
    check('a listing under no development links nothing; the map still does', [of('g4')[0], of('g5')], [null, ['dU', '1', 'NJ']]);
    check('it asks for the listings of the developments in hand only', db.asked.filter(a => a.t === 'properties').map(a => [a.cols, a.where]), [['asana_gid,dev_project_id,unit:core->>unit', ['dev_project_id=in.(dU)']]]);
  }

  /* a development started from a line keeps it by the line's number in its own facts (R12), so the next read doesn't wipe the link */
  {
    const devs = [{ id: 'dN', slug: '12-sample-ln', market: 'NJ', facts: { homes: 2, pipeline: [{ gid: 'g1', lot: '1' }, { gid: 'g2', lot: 2 }, { gid: 'g3' }] } }, { id: 'dO', slug: 'other', market: 'NJ', facts: { pipeline: [{ gid: 'g4' }, { gid: 'g6' }] } },
      { id: 'dP', slug: 'third', market: 'FL', facts: { pipeline: [{ gid: 'g6' }] } }, { id: 'dQ', slug: 'odd', market: 'FL', facts: { pipeline: 'g7' } }];
    const props = [{ asana_gid: 'g2', dev_project_id: 'dO', unit: '9' }, { asana_gid: 'g5', dev_project_id: 'dO', unit: '1' }];
    const db = fakeDb({ devs, props }), of = g => { const r = db.T.dev_pipeline.find(x => x.asana_gid === g); return [r.dev_project_id, r.lot]; };
    const h = home(), links = { g4: { slug: 'third' } };
    await go(db, network([thirtyEight()]), { home: h, links });
    check('the development\'s own lines are linked, with their house', ['g1', 'g2', 'g3'].map(of), [['dN', '1'], ['dN', '2'], ['dN', null]]);
    check('the list in code comes first, a listing\'s own task last', [of('g4'), of('g5')], [['dP', null], ['dO', '1']]);
    check('a line two developments claim links neither; facts in another shape link nothing', [of('g6'), of('g7')], [[null, null], [null, null]]);
    await go(db, network([thirtyEight()]), { home: h, links, now: NOW + 86400e3 });
    check('the next day\'s read keeps the links', ['g1', 'g2', 'g3'].map(of), [['dN', '1'], ['dN', '2'], ['dN', null]]);
    check('the read asks for the facts', db.asked.filter(a => a.t === 'dev_projects')[0].cols, 'id,slug,market,facts');
  }

  /* failures: Asana down, the database refusing; each is one log line and no row */
  {
    const lines = [], h = home();
    const down = { log: [], asana: createAsana({ asanaToken: 'tok-test-secret' }, { fetch: async () => ({ ok: false, status: 500, headers: { get: () => null }, json: async () => ({}) }) }) };
    const db = fakeDb(), r = await go(db, down, { home: h, log: m => lines.push(m) });
    check('Asana answering 500: not read, nothing written, one plain line, no token', [r.ok, db.writes.length, lines.length, /^pipeline 2026-12-18: not read \(Asana answered 500 for \/projects\/\d+\/sections\)$/.test(lines[0] || '')], [false, 0, 1, true]);
    const l2 = [];
    const r2 = await go(fakeDb({ failWrite: true }), network([thirtyEight()]), { log: m => l2.push(m) });
    check('the database refusing: not saved, with its status in the log', [r2.ok, l2], [false, ['pipeline 2026-12-18: not read (the database refused it, HTTP 500)']]);
  }

  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAIL (threw) ' + (e && e.stack || e)); process.exit(1); });
