/* ============================================================
   A development's Asana project is read because the development names it, not only because a portfolio does (R12, task 6): a project
   Start a development makes sits in no portfolio until a person puts it in one. helper/asana/read.js and helper/asana-sync.js, on the
   made-up Asana in helper/fixtures/synthetic/asana/ and an in-memory database.

     node scripts/test-asana-dev-projects.js
   ============================================================ */
'use strict';

process.env.GVC_HELPER_HOME = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'gvc-asana-devs-'));
const path = require('path');
const { createAsana } = require('../helper/asana/client.js');
const { replayFetch } = require('../helper/asana/replay.js');
const { readRun } = require('../helper/asana/read.js');
const { syncNow } = require('../helper/asana-sync.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const FIX = path.join(__dirname, '..', 'helper', 'fixtures', 'synthetic', 'asana');
const cfg = { asanaToken: 'tok-test', asana: Object.assign({}, require('../helper/config.js').DEFAULTS.asana) };
const NEW = '8000000000001';
const OLD = ['8000000000011', '8000000000012', '8000000000013'];   // the projects of an archived, a finished and a paused development
const known = cfg.asana.devs[0];
const task = { gid: '8100000000001', name: 'Sample framing', completed: false, completed_at: null, due_on: '2027-02-01', start_on: null, modified_at: '2026-12-22T10:00:00.000Z', num_subtasks: 0, memberships: [{ project: { gid: NEW }, section: { name: 'Build' } }], custom_fields: [] };
const asked = [];
const real = replayFetch(FIX, { projects: { [NEW]: { gid: NEW, name: '12 Sample St' } }, tasks: { [NEW]: [task] } });
const fetch = (url, o) => { asked.push(String(url)); return real(url, o); };
const reads = gid => asked.filter(u => u.indexOf('/projects/' + gid + '/tasks') !== -1).length;

(async () => {
  const asana = createAsana(cfg, { fetch });
  const base = await readRun({ asana, cfg, full: true, since: null });
  check('without a link the new project is not read', [base.ok, base.devs.some(d => d.project.gid === NEW), reads(NEW)], [true, false, 0]);

  asked.length = 0;
  const run = await readRun({ asana, cfg, full: true, since: null, devProjects: [NEW, known, NEW, null, ''] });
  const mine = run.devs.filter(d => d.project.gid === NEW);
  check('a linked project in no portfolio is read, once', [mine.length, mine[0] && mine[0].project.name, mine[0] && mine[0].tasks.length, mine[0] && mine[0].schedule.length, reads(NEW)], [1, '12 Sample St', 1, 1, 1]);
  check('one the settings already name is still read once', [run.devs.filter(d => d.project.gid === known).length, reads(known)], [1, 1]);
  check('and nothing else moved', [run.devs.length, run.listings.length], [base.devs.length + 1, base.listings.length]);
  check('the settings\' own list is not touched', cfg.asana.devs.indexOf(NEW), -1);

  asked.length = 0;
  await readRun({ asana, cfg, gids: {}, devProjects: [NEW] });
  check('the every-minute read never reads a development project', reads(NEW), 0);

  // the sync hands it every linked development
  const rows = { dev_projects: [{ id: 'd1', slug: '12-sample-st', label: '12 Sample St', market: 'NJ', status: 'active', archived_at: null, asana_project_gid: NEW, facts: {}, milestones: {}, version: 1 },
    ...[['d4', OLD[0], { archived_at: '2026-11-01' }], ['d5', OLD[1], { status: 'finished' }], ['d6', OLD[2], { status: 'dormant' }]].map(([id, gid, more]) => Object.assign({ id, slug: id, label: '9 Other Rd ' + id, market: 'NJ', status: 'active', archived_at: null, asana_project_gid: gid, facts: {}, milestones: {}, version: 1 }, more)),
    { id: 'd3', slug: 'none', label: 'None', market: 'NJ', status: 'active', archived_at: null, asana_project_gid: null, facts: {}, milestones: {}, version: 1 }] };
  const client = { ready: () => true, async select(t) { return JSON.parse(JSON.stringify(rows[t] || [])); }, async insert(t, r) { return [].concat(r).map((x, i) => Object.assign({ id: t + i, version: 1 }, x)); },
    async upsert(t, r) { return [].concat(r); }, async update(t, m, p) { return [Object.assign({}, m, p)]; } };
  asked.length = 0;
  await syncNow({ cfg, client, fetch, full: true, home: process.env.GVC_HELPER_HOME, now: new Date('2026-12-22T12:00:00Z') });
  check('the sync reads the linked one', reads(NEW), 1);
  check('but never one of an archived, a finished or a paused development', OLD.map(reads), [0, 0, 0]);
  asked.length = 0;
  await syncNow({ cfg, client, fetch, kind: 'people', home: process.env.GVC_HELPER_HOME, now: new Date('2026-12-22T12:00:00Z') });
  check('the people read doesn\'t', reads(NEW), 0);

  failures.forEach(f => console.log('FAIL  ' + f));
  console.log(pass + ' passed, ' + failures.length + ' failed');
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.log('FAIL  the test itself stopped: ' + e.stack); process.exit(1); });
