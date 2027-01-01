/* ============================================================
   Tests for the desktop helper's server (helper/server.js): it answers
   only the workspace's own address, only after pairing, and only on this PC.

   Plain Node 18+:  node scripts/test-helper-server.js
   Uses a throwaway config folder and a free port the system picks, so a running helper is
   left alone.
   ============================================================ */
'use strict';

const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');

process.env.GVC_HELPER_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-helper-test-'));
const { loadConfig } = require('../helper/config.js');
const { startServer, route } = require('../helper/server.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

let PORT = 0;   // the port the test's server was given
function req(method, p, headers, body) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const r = http.request({ host: '127.0.0.1', port: PORT, method, path: p,
      headers: Object.assign(data ? { 'content-type': 'application/json' } : {}, headers) }, res => {
      let text = '';
      res.on('data', c => { text += c; });
      res.on('end', () => {
        let json = null; try { json = JSON.parse(text); } catch (e) { /* not json */ }
        resolve({ status: res.statusCode, headers: res.headers, json });
      });
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

(async () => {
  /* The default home sits outside AppData: Windows gives packaged apps (the
     Claude app) a private copy of AppData, so a pairing code written from
     there would never reach the real helper. */
  const saved = process.env.GVC_HELPER_HOME;
  delete process.env.GVC_HELPER_HOME;
  check('default home outside AppData', require('../helper/config.js').home(), path.join(os.homedir(), '.gvc-helper'));
  process.env.GVC_HELPER_HOME = saved;
  /* the helper's own browser for Playwright lives in its home too, for the same reason */
  check('browsers live in the helper home', process.env.PLAYWRIGHT_BROWSERS_PATH, path.join(saved, 'browsers'));
  check('capture and render load the config first',
    ['de/capture.js', 'pdf/render.js'].every(f => /require\('\.\.\/config\.js'\)/.test(fs.readFileSync(path.join(__dirname, '..', 'helper', f), 'utf8'))), true);

  const cfg = Object.assign(loadConfig(), { port: 0, allowLocalSite: true });   // 0: a free port, so two test runs at once never clash
  check('config created', fs.existsSync(path.join(process.env.GVC_HELPER_HOME, 'config.json')), true);
  check('pair code is 6 digits', /^\d{6}$/.test(cfg.pairCode), true);
  check('default site', cfg.siteBase, 'https://matthewgvc.github.io');
  check('config is stable', loadConfig().pairCode, cfg.pairCode);

  route('POST', '/echo', body => Promise.resolve({ ok: true, body }));
  const server = await startServer(cfg);
  PORT = server.address().port;

  let r = await req('GET', '/health', { origin: 'https://matthewgvc.github.io' });
  check('health ok', [r.status, r.json && r.json.ok], [200, true]);
  check('unpaired health: liveness only', [r.json && 'account' in r.json, r.json && 'lastRuns' in r.json], [false, false]);
  r = await req('GET', '/health', { origin: 'https://matthewgvc.github.io', 'x-gvc-pair': cfg.pairCode });
  check('paired health: account and last runs', [r.json && r.json.paired, r.json && r.json.account, r.json && r.json.lastRuns], [true, false, {}]);
  check('acao exact', r.headers['access-control-allow-origin'], 'https://matthewgvc.github.io');

  r = await req('OPTIONS', '/sync', { origin: 'https://matthewgvc.github.io',
    'access-control-request-private-network': 'true', 'access-control-request-method': 'POST' });
  check('pna preflight', [r.status, r.headers['access-control-allow-private-network']], [204, 'true']);
  check('preflight allows pair header', /x-gvc-pair/.test(r.headers['access-control-allow-headers'] || ''), true);

  r = await req('GET', '/health', { origin: 'https://example.com' });
  check('foreign origin', [r.status, r.headers['access-control-allow-origin']], [403, undefined]);

  r = await req('POST', '/echo', {}, {});
  check('no origin', r.status, 403);

  r = await req('POST', '/echo', { origin: 'http://localhost:8080' }, {});
  check('no pair', r.status, 403);
  r = await req('POST', '/echo', { origin: 'http://localhost:8080', 'x-gvc-pair': '000000' === cfg.pairCode ? '111111' : '000000' }, {});
  check('wrong pair', r.status, 403);
  r = await req('POST', '/echo', { origin: 'http://localhost:8080', 'x-gvc-pair': cfg.pairCode }, { a: 1 });
  check('paired', [r.status, r.json && r.json.ok, r.json && r.json.body], [200, true, { a: 1 }]);

  r = await req('POST', '/nothing-here', { origin: 'http://localhost:8080', 'x-gvc-pair': cfg.pairCode }, {});
  check('unknown route', [r.status, r.json && r.json.ok], [404, false]);

  /* open a job folder in File Explorer: only existing folders under the Drive root, never a shell */
  const { openFolderRoute } = require('../helper/routes.js');
  const opened = [];
  const fakeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-root-'));
  fs.mkdirSync(path.join(fakeRoot, 'GVC - New York', 'A'), { recursive: true });
  const openFolder = openFolderRoute({ driveRoot: fakeRoot, launch: p => opened.push(p) });
  let o = await openFolder({ folder: 'GVC - New York/A' });
  check('opens a job folder', [o.ok, opened.length && opened[0] === path.join(fakeRoot, 'GVC - New York', 'A')], [true, true]);
  for (const bad of ['GVC - New York/../..', '..', 'C:/Windows', 'GVC - New York/missing', '', 'GVC - New York/A" & calc']) {
    o = await openFolder({ folder: bad }).catch(e => ({ ok: false, error: e.message }));
    check('refuses ' + JSON.stringify(bad), o.ok, false);
  }
  check('nothing else opened', opened.length, 1);
  o = await openFolder({ folder: 'GVC - New York\\A' });
  check('backslash paths too', [o.ok, opened[1] === path.join(fakeRoot, 'GVC - New York', 'A')], [true, true]);

  /* the real Google Drive link of a job folder or file: refused outside the Drive root and for paperwork */
  const { driveLinkRoute } = require('../helper/routes.js');
  const dl = driveLinkRoute({ driveRoot: fakeRoot });
  const jobDir = path.join(fakeRoot, 'GVC - New York', 'A');
  fs.mkdirSync(path.join(jobDir, 'Floorplan'), { recursive: true });
  fs.mkdirSync(path.join(jobDir, 'Docs'), { recursive: true });
  fs.writeFileSync(path.join(jobDir, 'Floorplan', 'plan.pdf'), 'x');
  fs.writeFileSync(path.join(jobDir, 'Docs', 'x.pdf'), 'x');
  fs.writeFileSync(path.join(jobDir, 'Exclusive - Jane Client.pdf'), 'x');
  const dlErr = b => dl(b).then(() => null, e => [e.status, e.message]);
  check('drive-link: outside Shared drives is 400', await dlErr({ folder: 'GVC - New York/../..' }), [400, "That isn't a path the helper reads."]);
  check('drive-link: a drive letter is refused', (await dlErr({ folder: 'C:/Windows' }))[0], 400);
  check('drive-link: Docs file is 403', await dlErr({ folder: 'GVC - New York/A', file: 'Docs/x.pdf' }), [403, "The workspace doesn't link that file."]);
  check('drive-link: loose paperwork file is 403', (await dlErr({ folder: 'GVC - New York/A', file: 'Exclusive - Jane Client.pdf' }))[0], 403);
  check('drive-link: a stream name on a file is 403', (await dlErr({ folder: 'GVC - New York/A', file: 'Floorplan/plan.pdf:user.drive.id' }))[0], 403);
  check('drive-link: file climbing out of the folder is refused', (await dlErr({ folder: 'GVC - New York/A', file: 'Floorplan/../../B/x.pdf' }))[0], 403);
  /* final review 4: a paperwork folder, or a whole shared drive, is never linked */
  fs.mkdirSync(path.join(jobDir, 'Marketing', 'Offer Docs'), { recursive: true });
  for (const p of [jobDir, path.join(jobDir, 'Docs'), path.join(jobDir, 'Marketing', 'Offer Docs'), path.join(fakeRoot, 'GVC - New York')])
    try { fs.writeFileSync(p + ':user.drive.id', 'SOMEID1234567'); } catch (e) { /* no streams off Windows: the 403 comes first anyway */ }
  check('drive-link: a Docs folder is 403', await dlErr({ folder: 'GVC - New York/A/Docs' }), [403, "The workspace doesn't link that folder."]);
  check('drive-link: a paperwork folder deeper down is 403', (await dlErr({ folder: 'GVC - New York\\A\\Marketing\\Offer Docs' }))[0], 403);
  check('drive-link: a paperwork folder with a file is 403', (await dlErr({ folder: 'GVC - New York/A/Docs', file: 'Floorplan/plan.pdf' }))[0], 403);
  check('drive-link: a whole shared drive is 403', (await dlErr({ folder: 'GVC - New York' }))[0], 403);
  fs.unlinkSync(jobDir + ':user.drive.id');
  check('drive-link: no Drive id is 404', await dlErr({ folder: 'GVC - New York/A' }), [404, 'No Drive id beside this item']);
  check('drive-link: a file with no id is 404', await dlErr({ folder: 'GVC - New York/A', file: 'Floorplan/plan.pdf' }), [404, 'No Drive id beside this item']);
  if (process.platform === 'win32') {
    fs.writeFileSync(jobDir + ':user.drive.id', 'FOLDERID1234567');
    fs.writeFileSync(path.join(jobDir, 'Floorplan', 'plan.pdf') + ':user.drive.id', 'FILEID1234567\n');
    check('drive-link: the folder link', await dl({ folder: 'GVC - New York/A' }), { url: 'https://drive.google.com/drive/folders/FOLDERID1234567' });
    check('drive-link: the file link', await dl({ folder: 'GVC - New York\\A', file: 'Floorplan\\plan.pdf' }), { url: 'https://drive.google.com/file/d/FILEID1234567/view' });
  }
  check('the real drive-link route points at the Drive root', /driveLinkRoute\(\{ driveRoot: 'G:\\\\Shared drives'/.test(fs.readFileSync(path.join(__dirname, '..', 'helper', 'routes.js'), 'utf8')), true);

  /* ---------- Asana in the schedule, the runner, the routes and /health ---------- */
  const { due } = require('../helper/schedule.js');
  const { createRunner } = require('../helper/runner.js');
  const at = s => new Date(s);
  const quiet = { de: at('2026-10-20T07:00:05'), scan: at('2026-10-20T02:00:05'), backup: at('2026-10-20T02:30:05'),
    asanaFull: at('2026-10-20T03:00:05'), people: at('2026-10-20T03:15:05') };
  // the every-minute Asana write (overhaul step 5) and events check (stage 2) are checked on their own below
  const dueA = (now, last) => due(at(now), last, { asana: true }).filter(k => k !== 'asanaWrite' && k !== 'asanaEvents');
  check('asana: 29 minutes since the last read is not due', dueA('2026-10-20T10:29:00', Object.assign({ asana: at('2026-10-20T10:00:00') }, quiet)), []);
  check('asana: 30 minutes is due', dueA('2026-10-20T10:30:00', Object.assign({ asana: at('2026-10-20T10:00:00') }, quiet)), ['asana']);
  const off = dueA('2026-10-20T08:00:00', { de: at('2026-10-19T07:00:05'), scan: at('2026-10-20T02:00:05'), backup: at('2026-10-20T02:30:05'),
    asana: at('2026-10-20T07:50:00'), asanaFull: at('2026-10-19T03:00:05'), people: at('2026-10-19T03:15:05') }).sort();
  check('PC off overnight: full read and People catch up, plus DE', off, ['asanaFull', 'de', 'people']);
  check('3:00 not reached: last night counts', dueA('2026-10-20T02:59:00', Object.assign({}, quiet, { asana: at('2026-10-20T02:45:00'),
    asanaFull: at('2026-10-19T03:00:05'), people: at('2026-10-19T03:15:05'), de: at('2026-10-19T07:00:05'), scan: at('2026-10-19T02:00:05'),
    backup: at('2026-10-19T02:30:05') })).sort(), ['backup', 'scan']);
  check('without the asana option the Asana jobs are never due', due(at('2026-10-20T08:00:00'), {}).sort(), ['backup', 'de', 'scan']);

  /* stage 5, Task 9: the nightly facts backup, a 2:45 slot that exists only under opts.factsBackup */
  const fbLast = Object.assign({}, quiet, { factsBackup: at('2026-10-19T02:45:05') });
  check('facts backup: without the option it is never due', due(at('2026-10-20T08:00:00'), {}).includes('factsBackup'), false);
  check('facts backup: 2:44 is before the slot, 2:46 is after it', [due(at('2026-10-20T02:44:00'), fbLast, { factsBackup: true }), due(at('2026-10-20T02:46:00'), fbLast, { factsBackup: true })], [[], ['factsBackup']]);
  check('facts backup: a PC that was off at 2:45 catches up at 8:00, and one that never ran it is due', [due(at('2026-10-20T08:00:00'), fbLast, { factsBackup: true }), due(at('2026-10-20T08:00:00'), quiet, { factsBackup: true })], [['factsBackup'], ['factsBackup']]);
  check('facts backup: once for a slot, not again that day', [due(at('2026-10-20T02:47:00'), Object.assign({}, quiet, { factsBackup: at('2026-10-20T02:46:00') }), { factsBackup: true }),
    due(at('2026-10-20T23:00:00'), Object.assign({}, quiet, { factsBackup: at('2026-10-20T02:46:00') }), { factsBackup: true })], [[], []]);
  check('facts backup: the next night it is due again', due(at('2026-10-21T02:46:00'), Object.assign({}, quiet, { factsBackup: at('2026-10-20T02:46:00') }), { factsBackup: true }).includes('factsBackup'), true);
  const ldLast = Object.assign({}, quiet, { leads: at('2026-10-20T05:00:05') });
  check('leads: without the option it is never due', due(at('2026-10-20T08:00:00'), {}).includes('leads'), false);
  check('leads: 4:59 is before the slot, 5:01 is after it', [due(at('2026-10-20T04:59:00'), ldLast, { leads: true }), due(at('2026-10-20T05:01:00'), Object.assign({}, quiet, { leads: at('2026-10-19T05:00:05') }), { leads: true })], [[], ['leads']]);
  check('leads: a PC that was off at 5:00 catches up at 8:00, and one that never ran it (a restart) is due', [due(at('2026-10-20T08:00:00'), Object.assign({}, quiet, { leads: at('2026-10-19T05:00:05') }), { leads: true }), due(at('2026-10-20T08:00:00'), quiet, { leads: true })], [['leads'], ['leads']]);
  check('leads: once for a slot, not again that day, and due again the next morning', [due(at('2026-10-20T23:00:00'), ldLast, { leads: true }), due(at('2026-10-21T05:01:00'), ldLast, { leads: true }).filter(k => k === 'leads')], [[], ['leads']]);
  check('newsletter: only with the option, not at 5:19, due at 5:21, once a day', [due(at('2026-10-20T08:00:00'), {}).includes('newsletter')].concat(['2026-10-20T05:19:00', '2026-10-20T05:21:00'].map(t => due(at(t), Object.assign({}, quiet, { newsletter: at('2026-10-19T05:20:05') }), { newsletter: true }).includes('newsletter')), due(at('2026-10-20T23:00:00'), Object.assign({}, quiet, { newsletter: at('2026-10-20T05:20:05') }), { newsletter: true }).includes('newsletter')), [false, false, true, false]);
  const plLast = Object.assign({}, quiet, { pipeline: at('2026-10-20T04:30:05') });
  check('pipeline: without the option it is never due', due(at('2026-10-20T08:00:00'), {}).includes('pipeline'), false);
  check('pipeline: 4:29 is before the slot, 4:31 is after it', [due(at('2026-10-20T04:29:00'), plLast, { pipeline: true }), due(at('2026-10-20T04:31:00'), Object.assign({}, quiet, { pipeline: at('2026-10-19T04:30:05') }), { pipeline: true })], [[], ['pipeline']]);
  check('pipeline: a PC that was off at 4:30 catches up at 8:00, and one that never ran it (a restart) is due', [due(at('2026-10-20T08:00:00'), Object.assign({}, quiet, { pipeline: at('2026-10-19T04:30:05') }), { pipeline: true }), due(at('2026-10-20T08:00:00'), quiet, { pipeline: true })], [['pipeline'], ['pipeline']]);
  check('pipeline: once for a slot, and due again the next morning', [due(at('2026-10-20T23:00:00'), plLast, { pipeline: true }), due(at('2026-10-21T04:31:00'), plLast, { pipeline: true }).filter(k => k === 'pipeline')], [[], ['pipeline']]);
  check('pipeline: it needs no other option; with Asana on it sits beside the Asana slots', [due(at('2026-10-20T04:31:00'), Object.assign({}, quiet, { pipeline: at('2026-10-19T04:30:05') }), { pipeline: true, asana: true }).includes('pipeline')], [true]);
  const clWas = Object.assign({}, quiet, { closings: at('2026-10-19T04:45:05') }), clNow = Object.assign({}, quiet, { closings: at('2026-10-20T04:45:05') });
  check('closings: never without the option; not at 4:44, due at 4:46, once for a slot', [due(at('2026-10-20T08:00:00'), clWas, {}).includes('closings'), due(at('2026-10-20T04:44:00'), clWas, { closings: true }), due(at('2026-10-20T04:46:00'), clWas, { closings: true }), due(at('2026-10-20T23:00:00'), clNow, { closings: true })], [false, [], ['closings'], []]);
  { const all = due(at('2026-10-20T08:00:00'), {}, { asana: true, closings: true }); check('closings: after a night with the PC off, the full Asana read goes first', all.indexOf('asanaFull') !== -1 && all.indexOf('asanaFull') < all.indexOf('closings'), true); }
  check('leads: it needs no Asana option, and sits beside the Asana slots', [due(at('2026-10-20T05:01:00'), Object.assign({}, quiet, { leads: at('2026-10-19T05:00:05') }), { leads: true, asana: true }).includes('leads')], [true]);
  check('facts backup: it needs no Asana option, and with Asana on it sits beside the other slots', [due(at('2026-10-20T02:46:00'), fbLast, { factsBackup: true, asana: true }).includes('factsBackup'),
    require('../helper/schedule.js').TIMES.factsBackup], [true, undefined]);
  {
    const ranF = [], fbJobs = () => ({ factsBackup: async () => { ranF.push('facts'); } });
    const rF = createRunner({ jobs: fbJobs(), last: quiet });
    await rF.tick(at('2026-10-20T02:50:00'));
    await rF.tick(at('2026-10-20T02:51:00'));
    check('facts backup: the runner runs it once in one run', ranF.length, 1);
    const rF2 = createRunner({ jobs: fbJobs(), last: quiet });
    await rF2.tick(at('2026-10-20T03:10:00'));
    check('facts backup: after a restart it may run again (a complete same-day file is never rewritten)', ranF.length, 2);
    const rF3 = createRunner({ jobs: { de: async () => {} }, last: quiet });
    await rF3.tick(at('2026-10-20T03:10:00'));
    check('facts backup: a runner without the job never records one', Object.keys(rF3.lastRuns()).includes('factsBackup'), false);
  }

  const ranA = [];
  const mk = (jobs, last) => createRunner({ jobs, last });
  const run1 = mk({ asana: async () => { ranA.push('asana'); }, asanaFull: async () => { ranA.push('asanaFull'); }, people: async () => { ranA.push('people'); },
    de: async () => { ranA.push('de'); } },
  { de: at('2026-10-19T07:00:05'), scan: at('2026-10-20T02:00:05'), backup: at('2026-10-20T02:30:05'),
    asana: at('2026-10-20T07:00:00'), asanaFull: at('2026-10-19T03:00:05'), people: at('2026-10-19T03:15:05') });
  await run1.tick(at('2026-10-20T08:00:00'));
  check('start at 8:00: full read, People, DE once each; the plain read is folded into the full one', ranA.slice().sort(), ['asanaFull', 'de', 'people']);
  await run1.tick(at('2026-10-20T08:01:00'));
  check('nothing twice', ranA.length, 3);
  await run1.tick(at('2026-10-20T08:31:00'));
  check('30 minutes later the plain read runs', ranA[ranA.length - 1], 'asana');

  const ranB = [];
  const noTok = mk({ de: async () => { ranB.push('de'); } }, {});
  await noTok.tick(at('2026-10-20T08:00:00'));
  check('no token: the runner never calls an Asana job', ranB, ['de']);
  check('no token: nothing Asana in the last runs', Object.keys(noTok.lastRuns()).filter(k => /asana|people/.test(k)), []);

  /* a job that finishes without throwing but says it did not finish cleanly is a failure, not a success */
  const rf = mk({
    asanaWrite: async () => ({ ok: false, changes: 1, created: 0, errors: [{ what: 'conflict', detail: 'a note' }, { what: 'partial', detail: 'NJ listings could not be read' }], report: { ok: true, aborted: null } }),
    budget: async () => ({ ok: false, errors: [] }),
    asanaFull: async () => ({ ok: true, report: { ok: false, aborted: 'Asana refused the token' } }),
    people: async () => ({ ok: true, changes: 0, report: { ok: true, aborted: null } }) }, {});
  await rf.tick(at('2026-10-20T08:00:00'));
  const rfr = rf.lastRuns();
  check('runner: ok false with an error is a failure, with its detail', [rfr.asanaWrite.ok, rfr.asanaWrite.error], [false, 'NJ listings could not be read']);
  check('runner: ok false with nothing to say is a failure with the plain sentence', [rfr.budget && rfr.budget.ok, rfr.budget && rfr.budget.error], [false, 'The run did not finish cleanly']);
  check('runner: a report that stopped still fails with its own sentence', [rfr.asanaFull.ok, rfr.asanaFull.error], [false, 'Asana refused the token']);
  check('runner: a clean result stays a success', rfr.people.ok, true);

  /* /health */
  const { healthAsana } = require('../helper/server.js');
  check('health: no token', healthAsana({}, null), 'no token yet');
  check('health: token, nothing run yet', healthAsana({ asanaToken: 'x' }, { lastRuns: () => ({}) }), { at: null, ok: null });
  check('health: latest of the plain and full reads', healthAsana({ asanaToken: 'x' }, { lastRuns: () => ({
    asana: { at: '2026-10-20T10:00:00.000Z', ok: true }, asanaFull: { at: '2026-10-20T10:30:00.000Z', ok: false, error: 'Asana refused the token' } }) }),
  { at: '2026-10-20T10:30:00.000Z', ok: false, error: 'Asana refused the token' });

  /* routes */
  const { asanaSyncRoute, syncRoute } = require('../helper/routes.js');
  let calls = 0, release;
  const gate = new Promise(res => { release = res; });
  const slow = asanaSyncRoute(async () => { calls++; await gate; return { report: { ok: true, aborted: null }, changes: 3, created: 1, errors: [] }; });
  const p1 = slow(), p2 = slow();
  release();
  const [a1, a2] = await Promise.all([p1, p2]);
  check('two Asana reads at once share one run', [calls, JSON.stringify(a1) === JSON.stringify(a2), a1.ok, a1.changes], [1, true, true, 3]);
  const partialRun = await asanaSyncRoute(async () => ({ ok: false, report: { ok: true, aborted: null, warnings: ['NJ listings could not be read: x'] }, changes: 1, created: 0, errors: [] }))();
  check('/sync, Asana: a partial run is not OK, and says why', [partialRun.ok, partialRun.aborted], [false, 'NJ listings could not be read: x']);
  const noPlanRun = await asanaSyncRoute(async () => ({ ok: false, report: { ok: true, aborted: null, warnings: [] }, changes: 0, created: 0, errors: [{ what: 'no plan', detail: 'No link plan applied yet' }] }))();
  check('/sync, Asana: no plan yet is not OK, and says why', [noPlanRun.ok, noPlanRun.aborted], [false, 'No link plan applied yet']);
  const noted = await asanaSyncRoute(async () => ({ ok: false, report: { ok: true, aborted: null, warnings: ['a task\'s checklist could not be read', 'NJ listings could not be read: x'] }, changes: 1, created: 0,
    errors: [{ what: 'conflict', detail: 'a note' }, { what: 'partial', detail: 'NJ listings could not be read: x' }] }))();
  check('/sync, Asana: the real reason, not a note or a small warning before it', noted.aborted, 'NJ listings could not be read: x');
  const both = await syncRoute({
    asana: async () => ({ ok: true, changes: 2, created: 0, skipped: 0, aborted: null }),
    de: async () => ({ ok: true, changes: 5, created: 1, skipped: 0, aborted: null }) })();
  check('/sync returns Asana and DE', [both.asana.changes, both.de.changes], [2, 5]);
  const half = await syncRoute({ asana: async () => { throw new Error('No Asana token yet'); }, de: async () => ({ ok: true, changes: 1 }) })();
  check('/sync: no Asana token still runs DE', [half.asana.ok, half.asana.error, half.de.ok], [false, 'No Asana token yet', true]);
  r = await req('POST', '/sync', { origin: 'http://localhost:8080' }, {});
  check('/sync from an unpaired origin is refused', r.status, 403);
  r = await req('POST', '/asana/project', { origin: 'http://localhost:8080' }, {});
  check('/asana/project from an unpaired origin is refused', r.status, 403);
  // routes no page called, taken out: each answers as any unknown route does
  for (const gone of ['/de/dry-run', '/de/sync', '/asana/sync', '/folders/run']) {
    r = await req('POST', gone, { origin: 'http://localhost:8080', 'x-gvc-pair': cfg.pairCode }, {});
    check(gone + ' is gone', [r.status, r.json], [404, { ok: false, error: 'The helper has no ' + gone + '.' }]);
  }

  /* startRunner's pieces: token gate, last-run map, one shared Asana run */
  const { asanaJobs, lastFromRuns, readLastRuns, lastBackup } = require('../helper/runner.js');
  /* C1: startup reads only the newest run of each kind (and the newest full Asana read) */
  const runRows = [
    { kind: 'asana', started_at: '2026-10-18T03:00:00Z', totals: { full: true, unlinked: [] } },
    { kind: 'asana', started_at: '2026-10-19T03:00:00Z', totals: { full: true, unlinked: [] } },
    { kind: 'asana', started_at: '2026-10-20T10:00:00Z', totals: { full: false, unlinked: [] } },
    { kind: 'people', started_at: '2026-10-20T03:15:00Z', totals: null },
    { kind: 'de', started_at: '2026-10-19T07:00:00Z' }, { kind: 'de', started_at: '2026-10-20T07:00:00Z' },
    { kind: 'scan', started_at: '2026-10-20T06:00:00Z' }];
  const runCalls = [];
  const runClient = { select: async (t, m, cols, o) => {
    runCalls.push({ t, m, cols, o });
    const hit = runRows.filter(r => Object.keys(m || {}).every(k => {
      const j = /^(\w+)->>(\w+)$/.exec(k);
      return String(j ? (r[j[1]] || {})[j[2]] : r[k]) === String(m[k]);
    })).sort((a, b) => (a.started_at < b.started_at ? 1 : -1));
    return hit.slice(0, o && o.limit ? o.limit : hit.length).map(r => { const x = {}; String(cols || '*').split(',').forEach(c => { if (c === '*' || c in r) Object.assign(x, c === '*' ? r : { [c]: r[c] }); }); return x; });
  } };
  const lr = typeof readLastRuns === 'function' ? lastFromRuns(await readLastRuns(runClient)) : {};
  check('startup last map from small reads: plain, full, people, de, scan', ['asana', 'asanaFull', 'people', 'de', 'scan'].map(k => lr[k] ? lr[k].toISOString() : null),
    ['2026-10-20T10:00:00.000Z', '2026-10-19T03:00:00.000Z', '2026-10-20T03:15:00.000Z', '2026-10-20T07:00:00.000Z', '2026-10-20T06:00:00.000Z']);
  check('startup reads: every one newest first, limit 1, never the totals', runCalls.length > 0 && runCalls.every(c => c.t === 'sync_runs' && c.o && c.o.order === 'started_at.desc' && c.o.limit === 1 && !/totals/.test(c.cols || '*') && (c.cols || '*') !== '*'), true);
  check('no token: no Asana jobs', Object.keys(asanaJobs({}, {})), []);
  check('token: asana, asanaFull, people jobs, the edits to Asana and the events check', Object.keys(asanaJobs({ asanaToken: 'x' }, {})).sort(), ['asana', 'asanaEvents', 'asanaFull', 'asanaWrite', 'people']);
  {
    const { accountsJobs } = require('../helper/runner.js');
    check('the accounts job exists only with the Asana token', [Object.keys(accountsJobs({}, {})), Object.keys(accountsJobs({ asanaToken: 'x' }, {}))], [[], ['accounts']]);
    check('the team\'s accounts: once a day at 3:20, only when the runner has the job, and at once when it has never run', [
      due(at('2026-10-20T03:19:00'), Object.assign({}, quiet, { accounts: at('2026-10-19T03:20:00') }), { accounts: true }),
      due(at('2026-10-20T03:20:00'), Object.assign({}, quiet, { accounts: at('2026-10-19T03:20:00') }), { accounts: true }),
      due(at('2026-10-20T10:00:00'), Object.assign({}, quiet), { accounts: true }),
      due(at('2026-10-20T10:00:00'), Object.assign({}, quiet), {})].map(l => l.includes('accounts')), [false, true, true, false]);
  }
  const minute = { asana: at('2026-10-20T10:00:00'), asanaWrite: at('2026-10-20T10:00:00'), asanaEvents: at('2026-10-20T10:00:00') };
  check('the edits to Asana: each minute, never without a token', [
    due(at('2026-10-20T10:01:00'), Object.assign({}, minute, quiet), { asana: true }).filter(k => k !== 'asanaEvents'),
    due(at('2026-10-20T10:00:30'), Object.assign({}, minute, quiet), { asana: true }),
    due(at('2026-10-20T10:01:00'), Object.assign({}, quiet), {}).includes('asanaWrite')], [['asanaWrite'], [], false]);
  check('asanaEvents is due each minute with a token, never without', [
    due(at('2026-10-20T10:01:00'), Object.assign({}, minute, quiet), { asana: true }),
    due(at('2026-10-20T10:00:30'), Object.assign({}, minute, quiet), { asana: true }),
    due(at('2026-10-20T10:01:00'), Object.assign({ asana: at('2026-10-20T10:00:00'), asanaWrite: at('2026-10-20T10:00:00') }, quiet), { asana: true }).includes('asanaEvents'),
    due(at('2026-10-20T10:01:00'), Object.assign({}, quiet), {}).includes('asanaEvents')], [['asanaWrite', 'asanaEvents'], [], true, false]);
  {
    // the events check runs checkEvents through runAsana('events'), with sync = the plain syncNow itself (never runAsana again)
    const seenE = [];
    const syncE = async o => { seenE.push(o.kind); return { ok: true, report: { ok: true } }; };
    const fs2 = require('fs'), path2 = require('path');
    const homeE = fs2.mkdtempSync(path2.join(process.env.GVC_HELPER_HOME, 'events-'));
    const cE = { asanaToken: 'x', home: homeE, asana: { listings: { NYC: 'pN' } } };
    const okE = { select: async () => [], upsert: async (t, rows) => { seenE.push(t + ':' + rows[0].kind + ':' + rows[0].ok); return rows; } };
    const fetchE = async u => /\/tasks\?/.test(u) ? { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data: [] }) } : ({ ok: false, status: 412, headers: { get: () => null }, json: async () => ({ errors: [], sync: 'tok1' }) });
    const rE = await asanaJobs(cE, okE, syncE, { fetch: fetchE }).asanaEvents();
    check('the events job: a first check catches up through the plain sync', [rE.ok, seenE], [true, ['plain', 'sync_state:asana-events:true']]);
    check('the events job keeps its tokens in the helper home', (({ lastPlainAt, looked, unheard, heard, restarted, named, old, again, day, ...tokens }) => [tokens, typeof lastPlainAt])(JSON.parse(fs2.readFileSync(path2.join(homeE, 'asana-events.json'), 'utf8'))), [{ pN: 'tok1' }, 'string']);
    const fetchBad = async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data: [{ resource: { gid: 'g', resource_type: 'task' } }], sync: 'tok2', has_more: false }) });
    const okLinked = Object.assign({}, okE, { select: async () => [{ gid: 'g', property_id: 'p1' }] });
    const badE = await asanaJobs(cE, okLinked, async () => { throw new Error('boom'); }, { fetch: fetchBad }).asanaEvents();
    check('a failed events check says why on /health', [badE.ok, badE.aborted], [false, 'boom']);
  }
  const seen = [];
  const jobs = asanaJobs({ asanaToken: 'x' }, { c: 1 }, async o => { seen.push([!!o.full, o.kind || null, o.client.c]); return { report: { ok: true } }; });
  await jobs.asana(); await jobs.asanaFull(); await jobs.people();
  check('jobs pass full and people options', seen, [[false, null, 1], [true, null, 1], [false, 'people', 1]]);
  const lf = lastFromRuns([
    { kind: 'asana', started_at: '2026-10-19T03:00:00Z', totals: { full: true } },
    { kind: 'asana', started_at: '2026-10-20T09:30:00Z', totals: { full: false } },
    { kind: 'asana', started_at: '2026-10-20T10:00:00Z', totals: null },
    { kind: 'people', started_at: '2026-10-20T03:15:00Z', totals: null },
    { kind: 'de', started_at: '2026-10-20T07:00:00Z' }]);
  check('last map: plain, full, people, de', [lf.asana.toISOString(), lf.asanaFull.toISOString(), lf.people.toISOString(), lf.de.toISOString()],
    ['2026-10-20T10:00:00.000Z', '2026-10-19T03:00:00.000Z', '2026-10-20T03:15:00.000Z', '2026-10-20T07:00:00.000Z']);
  /* the last backup comes from the newest nightly folder that finished (has a manifest) */
  {
    const fsx = require('fs'), os = require('os'), px = require('path');
    const tmp = fsx.mkdtempSync(px.join(os.tmpdir(), 'gvc-backup-'));
    check('no exports folder: no last backup', lastBackup(px.join(tmp, 'none')), null);
    fsx.mkdirSync(px.join(tmp, 'supabase-nightly-2026-11-01'));
    fsx.writeFileSync(px.join(tmp, 'supabase-nightly-2026-11-01', 'manifest.json'), '{}');
    fsx.mkdirSync(px.join(tmp, 'supabase-nightly-2026-11-02'));   // unfinished: no manifest
    const was = fsx.statSync(px.join(tmp, 'supabase-nightly-2026-11-01', 'manifest.json')).mtime.getTime();
    check('last backup skips an unfinished folder', (lastBackup(tmp) || new Date(0)).getTime(), was);
    // the nightly folder is named for the local date, the clock the schedule runs on (an evening catch-up is still that day)
    const { nightlyDir } = require('../helper/runner.js');
    const evening = new Date(2026, 11, 12, 22, 30, 0);
    check('the nightly folder is named for the local date', px.basename(nightlyDir('/x', evening)), 'supabase-nightly-2026-12-12');
    check('the folder name matches what the last-backup scan and the rotation look for', /^supabase-nightly-\d{4}-\d{2}-\d{2}$/.test(px.basename(nightlyDir('/x', evening))), true);
    fsx.rmSync(tmp, { recursive: true, force: true });
  }
  let n = 0, rel2;
  const g2 = new Promise(res => { rel2 = res; });
  const slowSync = async () => { n++; await g2; return { report: { ok: true }, changes: 1, created: 0, errors: [] }; };
  const sched = asanaJobs({ asanaToken: 'x' }, {}, slowSync).asanaFull();
  const click = asanaSyncRoute(slowSync)();
  rel2();
  await Promise.all([sched, click]);
  check('a scheduled run and a Sync now click share one run', n, 1);

  /* a different kind of run is never swallowed by the one in flight */
  const callsB = []; let relB;
  const gB = new Promise(res => { relB = res; });
  const syncB = async o => { callsB.push(o.full ? 'full' : o.kind === 'people' ? 'people' : 'plain'); if (callsB.length === 1) await gB; return { report: { ok: true }, changes: 0, created: 0, errors: [] }; };
  const jb = asanaJobs({ asanaToken: 'x' }, {}, syncB);
  const plainRun = jb.asana();
  const fullRun = jb.asanaFull();
  const peopleRun = jb.people();
  await new Promise(res => setImmediate(res));
  check('full and People wait while a plain run is in flight', callsB, ['plain']);
  relB();
  await Promise.all([plainRun, fullRun, peopleRun]);
  check('then each runs its own, one at a time', callsB, ['plain', 'full', 'people']);
  const callsC = []; let relC;
  const gC = new Promise(res => { relC = res; });
  const syncC = async o => { callsC.push(o.full ? 'full' : 'plain'); await gC; return { report: { ok: true }, changes: 0, created: 0, errors: [] }; };
  const fullC = asanaJobs({ asanaToken: 'x' }, {}, syncC).asanaFull();
  const clickC = asanaSyncRoute(syncC)();
  relC();
  await Promise.all([fullC, clickC]);
  check('a plain click during a full read shares it', callsC, ['full']);

  /* stage 5, Task 5 (decision 39): the 15-second look for a waiting edit to Asana */
  {
    const { asanaWritePoll } = require('../helper/runner.js');
    const mkDb = rows => { const seen = []; return { seen, select: async (t, f, cols, o) => { seen.push([t, f, cols, o]); return rows.filter(r => r.status === f.status).slice(0, o.limit); } }; };
    const pollNow = at('2026-10-20T10:00:07');
    const withDb = (rows, jobs) => { const db = mkDb(rows); const ran = []; const r = createRunner({ jobs: Object.assign({ asanaWrite: async () => { ran.push('write'); } }, jobs), last: quiet, pollWaiting: asanaWritePoll({ asanaToken: 'x' }, db) }); return { db, ran, r }; };
    const w1 = withDb([{ id: 1, status: 'waiting' }]);
    await w1.r.poll(pollNow);
    // (R3: the read names the writer's own field keys; a listing's stage rows join it only while the stage switch is on, test-asana-write.js)
    // the first look after a start also asks whether the app's own changes are stopped (notices.js); once, not each time
    check('poll: a waiting row starts the writer now, from one cheap read of one row', [w1.ran, w1.db.seen], [['write'], [['notices', { stop: true }, 'id,at,job,n,told_at,cleared_at', { order: 'id.desc', limit: 1 }], ['asana_writes', { status: 'waiting' }, 'id', { limit: 1, where: ['field=in.(agentIds,lotSize,zip,county,mapsUrl,listingUrl)'] }]]]);
    check('poll: the run is recorded for /health', w1.r.lastRuns().asanaWrite, { at: pollNow.toISOString(), ok: true });
    const w2 = withDb([{ id: 1, status: 'done' }, { id: 2, status: 'working' }]);
    await w2.r.poll(pollNow);
    check('poll: no waiting row means no write (and the writer, which is the only caller of Asana, never starts)', w2.ran, []);
    // two overlapping looks start one writer
    let relW; const gW = new Promise(res => { relW = res; });
    const w3 = withDb([{ id: 1, status: 'waiting' }], { asanaWrite: async () => { w3.ran.push('write'); await gW; } });
    const p1 = w3.r.poll(pollNow), p2 = w3.r.poll(pollNow);
    await new Promise(res => setImmediate(res));
    const p3 = w3.r.poll(pollNow);   // a third, while the writer is running
    relW(); await Promise.all([p1, p2, p3]);
    check('poll: overlapping looks start one writer', w3.ran, ['write']);
    // a tick in flight (here it is running the writer itself): the look reads nothing and starts nothing
    let relT; const gT = new Promise(res => { relT = res; });
    const w4 = withDb([{ id: 1, status: 'waiting' }], { asanaWrite: async () => { w4.ran.push('write'); await gT; } });
    const tk = w4.r.tick(at('2026-10-20T10:00:00'));
    await new Promise(res => setImmediate(res));
    await w4.r.poll(pollNow);
    check('poll: a job already running is waited for', [w4.ran, w4.db.seen.length], [['write'], 0]);
    relT(); await tk;
    await w4.r.poll(pollNow);
    check('poll: once that job ends the next look starts the writer', w4.ran, ['write', 'write']);
    // the tick and the look share one run: the look has just written, the tick's slot is taken
    const w5 = withDb([{ id: 1, status: 'waiting' }]);
    await w5.r.poll(at('2026-10-20T10:00:07'));
    await w5.r.tick(at('2026-10-20T10:00:30'));
    check('poll: the tick right after a look does not write again', w5.ran, ['write']);
    // off: no token, no poll check, no asanaWrite job
    check('poll: no Asana token, no poll read', asanaWritePoll({}, mkDb([])), null);
    const w6 = createRunner({ jobs: { de: async () => {} }, last: quiet, pollWaiting: asanaWritePoll({ asanaToken: 'x' }, mkDb([{ status: 'waiting' }])) });
    await w6.poll(pollNow);
    check('poll: a runner without the asanaWrite job does nothing', Object.keys(w6.lastRuns()), []);
    const dbOff = mkDb([{ status: 'waiting' }]); const ranOff = [];
    const w7 = createRunner({ jobs: { asanaWrite: async () => { ranOff.push(1); } }, last: quiet });
    await w7.poll(pollNow);
    check('poll: opts.asana off (no poll check given) never reads or writes', [ranOff, dbOff.seen], [[], []]);
    // a failed read, and a failed write, are recorded or swallowed; the next look still works
    const w8 = createRunner({ jobs: { asanaWrite: async () => { throw new Error('boom'); } }, last: quiet, pollWaiting: async () => true });
    await w8.poll(pollNow);
    check('poll: a failed write is recorded like a tick would record it', w8.lastRuns().asanaWrite, { at: pollNow.toISOString(), ok: false, error: 'boom' });
    const ranR = []; let nR = 0;
    const w9 = createRunner({ jobs: { asanaWrite: async () => { ranR.push(1); } }, last: quiet, pollWaiting: async () => { if (!nR++) throw new Error('db down'); return true; } });
    await w9.poll(pollNow); await w9.poll(pollNow);
    check('poll: a failed read is skipped, the next look goes on', ranR.length, 1);
    // start() sets a 15 s look beside the 60 s tick, stop() clears both
    const realSI = global.setInterval, realCI = global.clearInterval, timers = [], cleared = [];
    global.setInterval = (fn, ms) => { timers.push(ms); return timers.length; };
    global.clearInterval = id => { cleared.push(id); };
    try {
      const w10 = createRunner({ jobs: { asanaWrite: async () => {} }, last: quiet, pollWaiting: async () => false });
      w10.start(); w10.stop();
      const w11 = createRunner({ jobs: { de: async () => {} }, last: quiet });
      w11.start(); w11.stop();
    } finally { global.setInterval = realSI; global.clearInterval = realCI; }
    check('poll: start sets the 60 s tick and the 15 s look; without a poll only the tick', timers, [60000, 15000, 60000]);
    check('poll: stop clears both timers', cleared.length >= 2, true);
    check('poll: the runner source wires the poll only for an Asana token', /pollWaiting: asanaWritePoll\(cfg, client\)/.test(fs.readFileSync(path.join(__dirname, '..', 'helper', 'runner.js'), 'utf8')), true);
  }

  /* ---------- Slice 4: POST /piece writes the showsheet into the job folder ---------- */
  const { pieceRoute } = require('../helper/piece.js');
  const { insideJobPiece } = require('../helper/pdf/guard.js');
  const { archiveOld } = require('../helper/pdf/archive.js');
  const pRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-piece-'));
  const job = n => path.join(pRoot, 'GVC - New Jersey', n);
  ['1 Example St', '2 Example St', '3 Example St', '5 Example St', '1 Example St/Contracts'].forEach(n => fs.mkdirSync(job(n), { recursive: true }));
  fs.mkdirSync(path.join(job('2 Example St'), 'Show Sheet'));
  fs.mkdirSync(path.join(job('3 Example St'), 'Show Sheet'));
  fs.mkdirSync(path.join(job('3 Example St'), 'marketing', 'SHOWSHEETS'), { recursive: true });
  fs.writeFileSync(path.join(job('1 Example St'), 'Exclusive - Jane Client.pdf'), 'paper');
  const ROWS = {
    p1: { id: 'p1', drive_folder: 'GVC - New Jersey/1 Example St', label: '1 Example St 4A', market: 'NYC', core: { address: '1 Example St', unit: '4A' } },
    p2: { id: 'p2', drive_folder: 'GVC - New Jersey/2 Example St', label: '2 Example St', market: 'NJ', core: { address: '2 Example St' } },
    p3: { id: 'p3', drive_folder: 'GVC - New Jersey/3 Example St', label: '3 Example St', market: 'NJ', core: { address: '3 Example St' } },
    p5: { id: 'p5', drive_folder: 'GVC - New Jersey/5 Example St', label: '5 Example St', market: 'FL', core: { address: '5 Example St' } },
    none: { id: 'none', drive_folder: null, label: 'x', core: {} },
    gone: { id: 'gone', drive_folder: 'GVC - New Jersey/Missing St', label: 'x', core: {} },
    paper: { id: 'paper', drive_folder: 'GVC - New Jersey/1 Example St/Contracts', label: 'x', core: {} },
    climb: { id: 'climb', drive_folder: 'GVC - New Jersey/../../x', label: 'x', core: {} }
  };
  const DOCS = {};
  let renders = 0, linkTries = 0;
  const FILING = [];   // file_marks: files a person added that are waiting to be sorted
  const pdb = { select: async (t, m) => t === 'file_marks' ? FILING.filter(r => r.property_id === m.property_id && r.status === m.status) : t === 'properties' ? (ROWS[m.id] ? [ROWS[m.id]] : []) : (DOCS[m.property_id] ? [DOCS[m.property_id]] : []) };
  // files made back to back share one time on this PC (258 of 300 pairs, 2026-12-31), and only an older one is archived: builds are kept apart as real ones are
  const apart = route => async (...a) => { await new Promise(r => setTimeout(r, 40)); return route(...a); };
  const piece = apart((...a) => made(...a)), made = pieceRoute({ db: pdb, driveRoot: pRoot, today: () => '2026-10-22', sleep: async () => {},
    render: async o => { renders++; return { pdf: Buffer.alloc(1024, 'x'), label: o.state.address + (o.state.unit ? ' ' + o.state.unit : ''), pages: 2 }; },
    driveLink: () => (++linkTries >= 3 ? 'https://drive.google.com/file/d/FILEID1234567/view' : null) });
  const cfgP = { siteBase: 'http://localhost:8080' };
  const S = (address, unit) => ({ address, unit: unit || '' });
  const pErr = b => piece(b, cfgP).then(() => null, e => [e.status, e.message]);
  const countFiles = d => { let n = 0; (function walk(x) { fs.readdirSync(x, { withFileTypes: true }).forEach(e => { if (e.isDirectory()) walk(path.join(x, e.name)); else n++; }); })(d); return n; };

  check('piece: another tool is 400', (await pErr({ propertyId: 'p1', tool: 'postcard', state: {} }))[0], 400);
  check('piece: no job named is 400', (await pErr({ tool: 'showsheet', state: {} }))[0], 400);
  check('piece: unknown job is 404', (await pErr({ propertyId: 'zz', tool: 'showsheet', state: {} }))[0], 404);
  check('piece: no folder', await pErr({ propertyId: 'none', tool: 'showsheet', state: {} }), [409, 'This listing has no Drive folder linked.']);
  check('piece: gone folder', await pErr({ propertyId: 'gone', tool: 'showsheet', state: {} }), [404, 'The listing\'s Drive folder isn\'t on this computer.']);
  check('piece: paperwork path', (await pErr({ propertyId: 'paper', tool: 'showsheet', state: {} }))[0], 403);
  check('piece: a climbing folder is refused', (await pErr({ propertyId: 'climb', tool: 'showsheet', state: {} }))[0], 400);
  FILING.push({ property_id: 'p1', status: 'waiting' });
  check('piece: not while a person\'s files wait to be sorted there', (await pErr({ propertyId: 'p1', tool: 'showsheet', state: S('1 Example St') }))[0], 409);
  FILING.length = 0;
  check('piece: refused before drawing, nothing written', [renders, countFiles(job('1 Example St'))], [0, 1]);

  let out = await piece({ propertyId: 'p2', tool: 'showsheet', state: S('2 Example St'), paper: 'a5' }, cfgP);
  check('piece: an existing Show Sheet at the top is used', [out.path, out.folderMade, out.pages, out.size], ['Show Sheet/Showsheet - 2 Example St - 2026-10-22.pdf', false, 2, 1024]);
  check('piece: Drive link retried until it appears', [out.url, linkTries], ['https://drive.google.com/file/d/FILEID1234567/view', 3]);
  out = await piece({ propertyId: 'p3', tool: 'showsheet', state: S('3 Example St') }, cfgP);
  check('piece: the top folder first, any case', out.path, 'Show Sheet/Showsheet - 3 Example St - 2026-10-22.pdf');
  out = await piece({ propertyId: 'p5', tool: 'showsheet', state: S('5 Example St') }, cfgP);
  check('piece: none → Showsheet made', [out.path, out.folderMade, out.archived], ['Showsheet/Showsheet - 5 Example St - 2026-10-22.pdf', true, null]);

  {
    /* pieceDir: the job's top first, then the old Marketing\; none → made flat at the top */
    const { pieceDir } = require('../helper/pdf/piece-folder.js');
    const SPEC = require('../helper/pieces.js').PIECES.showsheet;
    const pd = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-piecedir-'));
    const at = n => { const j = path.join(pd, n); fs.mkdirSync(j, { recursive: true }); return j; };
    const empty = at('empty'), oldJob = at('old'), both = at('both');
    fs.mkdirSync(path.join(oldJob, 'Marketing', 'Show Sheet'), { recursive: true });
    fs.mkdirSync(path.join(both, 'Showsheet')); fs.mkdirSync(path.join(both, 'Marketing', 'Showsheet'), { recursive: true });
    const rel = (j, x) => [path.relative(j, x.dir).split(path.sep).join('/'), x.made];
    check('pieceDir: an empty job gets Showsheet at its top', rel(empty, pieceDir(empty, SPEC)), ['Showsheet', true]);
    check('pieceDir: an old Marketing\Show Sheet is used', rel(oldJob, pieceDir(oldJob, SPEC)), ['Marketing/Show Sheet', false]);
    check('pieceDir: a top Showsheet wins over Marketing\Showsheet', rel(both, pieceDir(both, SPEC)), ['Showsheet', false]);
    fs.rmSync(pd, { recursive: true, force: true });
  }
  const first = await piece({ propertyId: 'p1', tool: 'showsheet', state: S('1 Example St', '4A') }, cfgP);
  check('piece: first build', [first.path, first.archived], ['Showsheet/Showsheet - 1 Example St 4A - 2026-10-22.pdf', null]);
  const rec = x => ({ path: x.path, name: x.name, size: x.size, modified: x.modified, via: 'helper' });
  DOCS.p1 = { output: rec(first), outputs: [rec(first)] };
  let before = countFiles(job('1 Example St'));
  const second = await piece({ propertyId: 'p1', tool: 'showsheet', state: S('1 Example St', '4A') }, cfgP);
  check('piece: second build same day gets (2)', second.name, 'Showsheet - 1 Example St 4A - 2026-10-22 (2).pdf');
  check('archive moved', second.archived, { from: first.path, to: 'Showsheet/Archive/Showsheet - 1 Example St 4A - 2026-10-22.pdf' });
  check('archive: the old file is in Archive, nothing deleted', [fs.existsSync(path.join(job('1 Example St'), ...second.archived.to.split('/'))), countFiles(job('1 Example St'))], [true, before + 1]);

  DOCS.p1 = { output: rec(second), outputs: [rec(second), rec(first)] };
  fs.appendFileSync(path.join(job('1 Example St'), ...second.path.split('/')), 'edited by hand');
  before = countFiles(job('1 Example St'));
  const third = await piece({ propertyId: 'p1', tool: 'showsheet', state: S('1 Example St', '4A') }, cfgP);
  check('archive: a changed older one goes too', [third.archived.from, third.left], [second.path, []]);
  check('archive: the new PDF is written beside it', [fs.existsSync(path.join(job('1 Example St'), ...third.path.split('/'))), countFiles(job('1 Example St'))], [true, before + 1]);

  DOCS.p1 = { output: Object.assign(rec(third), { path: 'Showsheet/Gone.pdf' }), outputs: [Object.assign(rec(third), { path: 'Showsheet/Gone.pdf' })] };
  const fourth = await piece({ propertyId: 'p1', tool: 'showsheet', state: S('1 Example St', '4A') }, cfgP);
  check('archive: a recorded file that isn\'t there any more is nothing to say', [fourth.archived, fourth.left], [null, []]);
  DOCS.p1 = { output: rec(fourth), outputs: [] };
  const noRec = await piece({ propertyId: 'p1', tool: 'showsheet', state: S('1 Example St', '4A') }, cfgP);
  check('archive: a file not in outputs goes too', [!!noRec.archived.to, noRec.left], [true, []]);
  DOCS.p1 = { output: Object.assign(rec(third), { via: 'print' }), outputs: [rec(third)] };
  check('archive: a sheet printed by hand has no older file of ours to name', (await piece({ propertyId: 'p1', tool: 'showsheet', state: S('1 Example St', '4A') }, cfgP)).archived, null);
  DOCS.p1 = { output: Object.assign(rec(third), { path: '../../Exclusive - Jane Client.pdf' }), outputs: [Object.assign(rec(third), { path: '../../Exclusive - Jane Client.pdf' })] };
  check('archive: a recorded path outside the folder isn\'t followed', (await piece({ propertyId: 'p1', tool: 'showsheet', state: S('1 Example St', '4A') }, cfgP)).archived, null);
  check('archive: paperwork untouched', fs.existsSync(path.join(job('1 Example St'), 'Exclusive - Jane Client.pdf')), true);

  /* Archive clash → (2), never overwritten */
  const sheetDir = path.join(job('1 Example St'), 'Showsheet');
  const PCS = require('../helper/pieces.js').PIECES;
  const put = (dir, n, text) => { fs.writeFileSync(path.join(dir, n), text || n); const st = fs.statSync(path.join(dir, n)); return { size: st.size, modified: st.mtime.toISOString(), via: 'helper' }; };
  const oldRec = Object.assign({ path: 'Showsheet/Showsheet - Old.pdf' }, put(sheetDir, 'Showsheet - Old.pdf', 'old one'));
  fs.writeFileSync(path.join(sheetDir, 'Archive', 'Showsheet - Old.pdf'), 'already archived');
  fs.utimesSync(path.join(sheetDir, 'Showsheet - Old.pdf'), new Date('2026-06-12T12:00:00Z'), new Date('2026-06-12T12:00:00Z'));
  put(sheetDir, 'Showsheet - now.pdf');
  check('archive clash gets (2)', archiveOld({ jobAbs: job('1 Example St'), dir: sheetDir, keep: path.join(sheetDir, 'Showsheet - now.pdf'), spec: PCS.showsheet, outputs: [oldRec] }).moved.filter(m => /Old/.test(m.from)),
    [{ from: 'Showsheet/Showsheet - Old.pdf', to: 'Showsheet/Archive/Showsheet - Old (2).pdf' }]);
  check('archive clash: the first one is untouched', fs.readFileSync(path.join(sheetDir, 'Archive', 'Showsheet - Old.pdf'), 'utf8'), 'already archived');

  {
  /* only the current version stays at the folder's top (D124; Matt, 2026-12-31: "Keep it.") */
  const swJob = path.join(pRoot, 'GVC - New Jersey', '9 Sweep St'), swDir = path.join(swJob, 'Show Sheet');
  fs.mkdirSync(path.join(swDir, 'Archive'), { recursive: true });
  const NEW = 'Showsheet - 9 Sweep St - 2026-12-31.pdf', AI = '9 Sweep St.ai', HAND = '9 Sweep St.pdf', OTHER = '10 Other St.pdf', OURS = 'Showsheet - 9 Sweep St - 2026-11-01.pdf', LATER = 'Being drawn now.ai';
  const was = new Date('2026-06-12T12:00:00Z'), old = n => { put(swDir, n); fs.utimesSync(path.join(swDir, n), was, was); };
  [AI, HAND, OTHER, OURS, 'desktop.ini', 'Signed Contract.pdf'].forEach(old);
  fs.mkdirSync(path.join(swDir, 'Old layouts')); fs.utimesSync(path.join(swDir, 'Old layouts'), was, was);
  fs.writeFileSync(path.join(swDir, 'Archive', AI), 'archived before');
  put(swDir, NEW); put(swDir, LATER);
  fs.utimesSync(path.join(swDir, LATER), new Date(Date.now() + 60000), new Date(Date.now() + 60000));
  const swOpt = { jobAbs: swJob, dir: swDir, keep: path.join(swDir, NEW), spec: PCS.showsheet, outputs: [] };
  check('archive plan: every older file, and it reads only', [require('../helper/pdf/archive.js').plan(swOpt), fs.readdirSync(path.join(swDir, 'Archive'))], [{ move: [OTHER, AI, HAND, OURS], left: [] }, [AI]]);
  check('archive plan: judged by the time given, when nothing was made', require('../helper/pdf/archive.js').plan(Object.assign({}, swOpt, { before: was.getTime() })), { move: [], left: [] });
  // one file that won't move never stops the others, and is said
  const realRename = fs.renameSync;
  fs.renameSync = (f, t) => { if (path.basename(f) === HAND) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return realRename(f, t); };
  let sw;
  try { sw = archiveOld(swOpt); } finally { fs.renameSync = realRename; }
  check('archive: one locked file is said, the others go, a taken name gets (2)', [sw.moved.map(m => m.to).sort(), sw.left],
    [['Show Sheet/Archive/' + OTHER, 'Show Sheet/Archive/9 Sweep St (2).ai', 'Show Sheet/Archive/' + OURS].sort(), [{ name: HAND, why: 'stuck' }]]);
  check('archive: the first one of that name is untouched', fs.readFileSync(path.join(swDir, 'Archive', AI), 'utf8'), 'archived before');
  sw = archiveOld(swOpt);
  check('archive: the locked one goes next time', [sw.moved.map(m => m.to), sw.left], [['Show Sheet/Archive/' + HAND], []]);
  check('archive: the new file, a newer one, folders, system files and paperwork stay', fs.readdirSync(swDir).filter(n => n !== 'Archive').sort(), [LATER, NEW, 'Old layouts', 'Signed Contract.pdf', 'desktop.ini'].sort());
  check('archive: nothing older, nothing moves', archiveOld(swOpt), { moved: [], left: [] });
  // one that can't be read is said; one that went meanwhile isn't
  old(HAND);
  const realStat = fs.statSync, statAs = code => { fs.statSync = function (f) { if (path.basename(String(f)) === HAND) throw Object.assign(new Error(code), { code }); return realStat.apply(fs, arguments); };
    try { return archiveOld(swOpt).left; } finally { fs.statSync = realStat; } };
  check('archive: one that can\'t be read is said, one that is gone isn\'t', [statAs('EPERM'), statAs('ENOENT')], [[{ name: HAND, why: 'stuck' }], []]);
  // an address can hold a paperwork word: ours goes only by its record and when piece.js allows the name; anything else like that is never moved or named
  const D = 'Showsheet - 510 Deal Lake Drive - 2026-11-01.pdf', dRec = Object.assign({ path: 'Show Sheet/' + D }, put(swDir, D)), yes = { outputs: [dRec], allowed: () => true };
  const deal = o => { const p = require('../helper/pdf/archive.js').plan(Object.assign({}, swOpt, o)); return [p.move.includes(D), p.left.map(l => l.name)]; };
  check('archive: a paperwork word: not without the record, the piece\'s say, or our own Print', [deal({ outputs: [dRec] }), deal({ allowed: () => true }), deal({ outputs: [Object.assign({}, dRec, { via: 'print' })], allowed: () => true })], [[false, []], [false, []], [false, []]]);
  check('archive: a paperwork word: ours goes', deal(yes), [true, []]);
  fs.utimesSync(path.join(swDir, D), was, was);
  check('archive: a paperwork word: another date is not the file we recorded, so it stays and is said', deal(yes), [false, [D]]);
  check('archive: a paperwork word: and why', require('../helper/pdf/archive.js').plan(Object.assign({}, swOpt, yes)).left, [{ name: D, why: 'changed' }]);
  const asRec = (rec, allowed) => deal({ outputs: [Object.assign({}, dRec, { modified: was.toISOString() }, rec)], allowed: allowed || (() => true) });
  check('archive: a paperwork word: right date and size go; another size stays, said; another name or a no from the piece stays, unsaid',
    [asRec({}), asRec({ size: dRec.size + 1 }), asRec({ path: 'Show Sheet/Showsheet - 512 Deal Lake Drive.pdf' }), asRec({}, () => false)], [[true, []], [false, [D]], [false, []], [false, []]]);
  // recorded, but not this piece's kind of name or file
  ['Offer - 510 Deal Lake Drive.pdf', 'Showsheet - 510 Deal Lake Drive.docx'].forEach(n => {
    const rec = Object.assign({ path: 'Show Sheet/' + n }, put(swDir, n));
    check('archive: a paperwork word: ' + n + ' never goes', require('../helper/pdf/archive.js').plan(Object.assign({}, swOpt, { outputs: [rec], allowed: () => true })), { move: [HAND], left: [] });
    fs.unlinkSync(path.join(swDir, n));
  });
  // a file called Archive: nothing can move, the older one is said
  const afJob = path.join(pRoot, 'GVC - New Jersey', '9 Flat St'), afDir = path.join(afJob, 'Showsheet'), H = 'Showsheet - 9 Flat St - 2026-11-01.pdf';
  fs.mkdirSync(afDir, { recursive: true });
  [H, 'Archive'].forEach(n => { put(afDir, n); fs.utimesSync(path.join(afDir, n), was, was); }); put(afDir, 'Showsheet - new.pdf');
  check('archive: a file called Archive stops the move, and only the older sheet is said', archiveOld({ jobAbs: afJob, dir: afDir, keep: path.join(afDir, 'Showsheet - new.pdf'), spec: PCS.showsheet, outputs: [] }), { moved: [], left: [{ name: H, why: 'stuck' }] });
  // an Archive that leads outside takes nothing
  const lkJob = path.join(pRoot, 'GVC - New Jersey', '9 Link St'), lkDir = path.join(lkJob, 'Showsheet'), away = path.join(pRoot, 'away');
  fs.mkdirSync(lkDir, { recursive: true }); fs.mkdirSync(away);
  const F = 'Showsheet - 9 Link St - 2026-11-01.pdf', fRec = Object.assign({ path: 'Showsheet/' + F }, put(lkDir, F)); fs.utimesSync(path.join(lkDir, F), was, was); put(lkDir, 'Showsheet - new.pdf');
  fs.symlinkSync(away, path.join(lkDir, 'Archive'), 'junction');
  check('archive: an Archive that leads outside the folder takes nothing, and it is said', [archiveOld({ jobAbs: lkJob, dir: lkDir, keep: path.join(lkDir, 'Showsheet - new.pdf'), spec: PCS.showsheet, outputs: [fRec] }), fs.readdirSync(away)],
    [{ moved: [], left: [{ name: F, why: 'stuck' }] }, []]);
  }

  /* the write guard */
  const jA = job('1 Example St');
  check('guard: in the showsheet folder', insideJobPiece(path.join(sheetDir, 'a.pdf'), jA, sheetDir), true);
  check('guard: in its Archive', insideJobPiece(path.join(sheetDir, 'Archive', 'a.pdf'), jA, sheetDir), true);
  check('guard: case does not matter', insideJobPiece(path.join(sheetDir.toUpperCase(), 'a.pdf'), jA, sheetDir), true);
  check('guard: ..\\..\\x.pdf refused', insideJobPiece(path.join(sheetDir, '..', '..', 'x.pdf'), jA, sheetDir), false);
  check('guard: look-alike Showsheet2 refused', insideJobPiece(path.join(jA, 'Showsheet2', 'a.pdf'), jA, sheetDir), false);
  check('guard: deeper than Archive refused', insideJobPiece(path.join(sheetDir, 'Archive', 'x', 'a.pdf'), jA, sheetDir), false);
  check('guard: a folder outside the job refused', insideJobPiece(path.join(pRoot, 'a.pdf'), jA, pRoot), false);
  check('guard: relative paths refused', insideJobPiece('a.pdf', jA, sheetDir), false);

  /* review fixes: the name is the job's, a stuck draw is capped, nothing after the write is an error */
  const { safeLabel } = require('../helper/piece.js');
  check('label: control characters out; a paperwork word stays in the name (writePiece refuses it instead, test-piece-paths.js)', safeLabel('12 Contract Ave\u0007 Signed'), '12 Contract Ave Signed');
  check('label: at most 80 characters', safeLabel('x'.repeat(200)).length, 80);
  ROWS.p6 = { id: 'p6', drive_folder: 'GVC - New Jersey/6 Example St', label: '6 Example St', market: 'NJ', core: { address: '6 Example St', unit: '2' } };
  fs.mkdirSync(job('6 Example St'));
  out = await piece({ propertyId: 'p6', tool: 'showsheet', state: S('../../Exclusive - Jane Client') }, cfgP);
  check('label: from the job row, never the posted state', out.name, 'Showsheet - 6 Example St 2 - 2026-10-22.pdf');
  const stuck = pieceRoute({ db: pdb, driveRoot: pRoot, today: () => '2026-10-22', sleep: async () => {}, renderMs: 50,
    render: () => new Promise(() => {}), driveLink: () => null });
  before = countFiles(job('6 Example St'));
  check('a draw that never ends is refused', await stuck({ propertyId: 'p6', tool: 'showsheet', state: S('6 Example St') }, cfgP).then(() => null, e => e.status), 504);
  check('a stuck draw writes nothing', countFiles(job('6 Example St')), before);
  const linkThrows = pieceRoute({ db: pdb, driveRoot: pRoot, today: () => '2026-10-22', sleep: async () => {},
    render: async () => ({ pdf: Buffer.alloc(10), pages: 2 }), driveLink: () => { throw new Error('stream busy'); } });
  out = await linkThrows({ propertyId: 'p6', tool: 'showsheet', state: S('6 Example St') }, cfgP);
  check('a Drive link error still answers ok', [out.ok, out.url], [true, null]);
  DOCS.p6 = { output: { path: 'Marketing/Showsheet/x.pdf:evil', size: 10, modified: 0, via: 'helper' }, outputs: [{ path: 'Marketing/Showsheet/x.pdf:evil', size: 10, modified: 0, via: 'helper' }] };
  const evil = await piece({ propertyId: 'p6', tool: 'showsheet', state: S('6 Example St') }, cfgP);
  check('archive: a stream name in the record isn\'t followed', [evil.archived, evil.moved.every(m => /^Showsheet\/Showsheet - /.test(m.from))], [null, true]);
  const noteAt = path.join(job('6 Example St'), 'Showsheet', 'notes.txt');
  fs.mkdirSync(path.dirname(noteAt), { recursive: true }); fs.writeFileSync(noteAt, 'notes');
  const NOTE = fs.statSync(noteAt);
  DOCS.p6 = { output: { path: 'Marketing/Showsheet/notes.txt', size: 10, modified: 0, via: 'helper' }, outputs: [{ path: 'Marketing/Showsheet/notes.txt', size: 5, modified: NOTE.mtime.toISOString(), via: 'helper' }] };
  const withNote = await piece({ propertyId: 'p6', tool: 'showsheet', state: S('6 Example St') }, cfgP);
  check('archive: any older file goes, whatever its kind', withNote.moved.some(m => m.to === 'Showsheet/Archive/notes.txt'), true);

  /* ---------- Slice 5: one /piece for every piece, a listing or a pitch ---------- */
  {
    const r5 = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-piece5-'));
    const j5 = n => path.join(r5, 'GVC - New Jersey', n);
    ['10 Example St', '11 Example St', '2026-10-01 12 Sample Ln', '13 Example St/Contracts', '14 Example St'].forEach(n => fs.mkdirSync(j5(n), { recursive: true }));
    fs.mkdirSync(path.join(j5('11 Example St'), 'Marketing', 'Postcards'), { recursive: true });
    fs.writeFileSync(path.join(j5('2026-10-01 12 Sample Ln'), '12 Sample Ln.pdf'), 'their own pitch');
    const PROPS = {
      l10: { id: 'l10', drive_folder: 'GVC - New Jersey/10 Example St', label: '10 Example St', market: 'NJ', core: { address: '10 Example St', unit: '' } },
      l11: { id: 'l11', drive_folder: 'GVC - New Jersey/11 Example St', label: '11 Example St', market: 'NJ', core: { address: '11 Example St' } },
      l14: { id: 'l14', drive_folder: 'GVC - New Jersey/14 Example St', label: '14 Example St', market: 'NYC', core: { address: '14 Example St' } }
    };
    const PITCHES = {
      q12: { id: 'q12', drive_folder: 'GVC - New Jersey/2026-10-01 12 Sample Ln', label: '12 Sample Ln', market: 'NJ', core: { address: '12 Sample Ln' } },
      q13: { id: 'q13', drive_folder: 'GVC - New Jersey/13 Example St/Contracts', label: '13 Example St', market: 'NJ', core: { address: '13 Example St' } },
      qnone: { id: 'qnone', drive_folder: null, label: 'x', core: {} }
    };
    const D5 = {};
    const asked = [];
    const db5 = { select: async (t, m) => {
      asked.push(t);
      if (t === 'properties') return PROPS[m.id] ? [PROPS[m.id]] : [];
      if (t === 'pitches') return PITCHES[m.id] ? [PITCHES[m.id]] : [];
      const k = (m.property_id || m.pitch_id) + '|' + m.tool;
      return D5[k] ? [D5[k]] : [];
    } };
    let drawn = [];
    const p5 = apart((...a) => made5(...a)), made5 = pieceRoute({ db: db5, driveRoot: r5, today: () => '2026-10-22', sleep: async () => {},
      render: async o => { drawn.push([o.tool, o.paper]); return { pdf: Buffer.alloc(2048, 'y'), pages: o.tool === 'brochure' ? 5 : 2 }; },
      driveLink: () => null });
    const e5 = b => p5(b, cfgP).then(() => null, e => [e.status, e.message]);
    const PNG = 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]).toString('base64');

    let o5 = await p5({ propertyId: 'l10', tool: 'brochure', state: { paper: 'half' } }, cfgP);
    check('brochure: Brochure made', [o5.path, o5.folderMade, o5.pages], ['Brochure/Brochure - 10 Example St - 2026-10-22.pdf', true, 5]);
    check('brochure: drawn with no paper forced', drawn[0], ['brochure', null]);
    o5 = await p5({ propertyId: 'l11', tool: 'postcard-listed', state: {} }, cfgP);
    check('postcard listed: an existing Postcards folder', o5.path, 'Marketing/Postcards/Just Listed Postcard - 11 Example St - 2026-10-22.pdf');
    o5 = await p5({ propertyId: 'l11', tool: 'postcard-sold', state: {} }, cfgP);
    check('postcard sold: beside it', o5.path, 'Marketing/Postcards/Just Sold Postcard - 11 Example St - 2026-10-22.pdf');
    o5 = await p5({ propertyId: 'l14', tool: 'seller', state: {} }, cfgP);
    check('seller on a listing: Pitch made', [o5.path, o5.folderMade], ['Pitch/Seller Package - 14 Example St - 2026-10-22.pdf', true]);
    const s1 = await p5({ pitchId: 'q12', tool: 'seller', state: {} }, cfgP);
    check('seller on a pitch: Pitch made in the pitch folder', [s1.path, s1.folderMade, asked.indexOf('pitches') !== -1], ['Pitch/Seller Package - 12 Sample Ln - 2026-10-22.pdf', true, true]);
    D5['q12|seller'] = { output: { path: s1.path, size: s1.size, modified: s1.modified, via: 'helper' }, outputs: [{ path: s1.path, size: s1.size, modified: s1.modified, via: 'helper' }] };
    const s2 = await p5({ pitchId: 'q12', tool: 'seller', state: {} }, cfgP);
    check('seller on a pitch: the older one into Pitch/Archive', [s2.name, s2.archived],
      ['Seller Package - 12 Sample Ln - 2026-10-22 (2).pdf', { from: s1.path, to: 'Pitch/Archive/' + s1.name }]);
    check('the pitch\'s own files untouched', fs.readFileSync(path.join(j5('2026-10-01 12 Sample Ln'), '12 Sample Ln.pdf'), 'utf8'), 'their own pitch');

    const m1 = await p5({ pitchId: 'q12', tool: 'pitch-map', image: PNG }, cfgP);
    check('map: written as sent, a .png, nothing drawn', [m1.path, m1.size, drawn.filter(d => d[0] === 'pitch-map').length], ['Pitch/Map - 12 Sample Ln - 2026-10-22.png', 48, 0]);
    D5['q12|pitch-map'] = { output: { path: m1.path, size: m1.size, modified: m1.modified, via: 'helper' }, outputs: [{ path: m1.path, size: m1.size, modified: m1.modified, via: 'helper' }] };
    const m2 = await p5({ pitchId: 'q12', tool: 'pitch-map', image: PNG }, cfgP);
    check('map: the older map archived', m2.archived, { from: m1.path, to: 'Pitch/Archive/' + m1.name });
    D5['q12|pitch-map'] = { output: { path: m2.path, size: 1, modified: m2.modified, via: 'helper' }, outputs: [{ path: m2.path, size: 1, modified: m2.modified, via: 'helper' }] };
    check('map: a changed older map goes too', (await p5({ pitchId: 'q12', tool: 'pitch-map', image: PNG }, cfgP)).archived.from,
      m2.path);
    o5 = await p5({ propertyId: 'l14', tool: 'pitch-map', image: PNG }, cfgP);
    check('map on a listing: beside its seller pitch', o5.path, 'Pitch/Map - 14 Example St - 2026-10-22.png');

    check('map: not a PNG refused', await e5({ pitchId: 'q12', tool: 'pitch-map', image: 'data:image/png;base64,' + Buffer.from('<svg onload=x>').toString('base64') }), [400, 'The map has to come as a PNG picture.']);
    check('map: a JPEG data URL refused', (await e5({ pitchId: 'q12', tool: 'pitch-map', image: 'data:image/jpeg;base64,AAAA' }))[0], 400);
    check('map: no image refused', (await e5({ pitchId: 'q12', tool: 'pitch-map', state: {} }))[0], 400);
    check('a postcard on a pitch refused', (await e5({ pitchId: 'q12', tool: 'postcard-listed', state: {} }))[0], 400);
    check('both owners named refused', await e5({ propertyId: 'l10', pitchId: 'q12', tool: 'seller', state: {} }), [400, 'The request didn\'t say which job.']);
    check('no owner named refused', (await e5({ tool: 'seller', state: {} }))[0], 400);
    check('a pitch with no folder', await e5({ pitchId: 'qnone', tool: 'seller', state: {} }), [409, 'This pitch has no Drive folder linked.']);
    check('an unknown pitch', (await e5({ pitchId: 'zz', tool: 'seller', state: {} }))[0], 404);
    check('a pitch folder that is paperwork', (await e5({ pitchId: 'q13', tool: 'seller', state: {} }))[0], 403);
    check('an inherited name is not a piece', (await e5({ propertyId: 'l10', tool: 'constructor', state: {} }))[0], 400);
    check('a brochure with no state refused', (await e5({ propertyId: 'l10', tool: 'brochure' }))[0], 400);
    check('a tool given as a list is refused', (await e5({ propertyId: 'l10', tool: ['brochure'], state: {} }))[0], 400);
    check('a state given as a list is refused', (await e5({ propertyId: 'l10', tool: 'brochure', state: [] }))[0], 400);
    // a job folder that is a junction pointing outside the Drive root is refused
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-outside-'));
    let linked = true;
    try { fs.symlinkSync(outside, j5('15 Linked St'), 'junction'); } catch (e) { linked = false; }
    if (linked) {
      PROPS.l15 = { id: 'l15', drive_folder: 'GVC - New Jersey/15 Linked St', label: '15 Linked St', market: 'NJ', core: { address: '15 Linked St' } };
      check('a job folder linked outside the Drive root is refused', (await e5({ propertyId: 'l15', tool: 'brochure', state: {} }))[0], 403);
      check('…and nothing was written there', fs.readdirSync(outside).length, 0);
      fs.rmdirSync(j5('15 Linked St'));   // removes the link only
    }
    /* Slice 6: the For Sale sign; the Open House flyer is gone */
    o5 = await p5({ propertyId: 'l11', tool: 'signage', state: {} }, cfgP);
    check('signage: Signage made', [o5.path, o5.folderMade], ['Signage/For Sale Sign - 11 Example St - 2026-10-22.pdf', true]);
    fs.mkdirSync(path.join(j5('14 Example St'), 'Signs'), { recursive: true });
    o5 = await p5({ propertyId: 'l14', tool: 'signage', state: {} }, cfgP);
    check('signage: an old Signs folder at the top is used', o5.path, 'Signs/For Sale Sign - 14 Example St - 2026-10-22.pdf');
    check('a sign for a pitch is refused', (await e5({ pitchId: 'q12', tool: 'signage', state: {} }))[0], 400);
    check('an open house flyer is refused (the tool is gone)', (await e5({ propertyId: 'l10', tool: 'open-house', state: {} }))[0], 400);
  }

  /* body sizes: /piece takes up to 40 MB, every other route 1 MB */
  const big = mb => ({ propertyId: 'nobody', tool: 'showsheet', state: { pad: 'x'.repeat(mb * 1024 * 1024) } });
  const pairH = { origin: 'http://localhost:8080', 'x-gvc-pair': cfg.pairCode };
  r = await req('POST', '/piece', { origin: 'http://localhost:8080' }, { propertyId: 'p1', tool: 'showsheet', state: {} });
  check('/piece unpaired is refused', r.status, 403);
  r = await req('POST', '/piece', pairH, big(2));
  check('/piece: a 2 MB body gets past the size check', [r.status !== 413, r.json && r.json.error !== 'That request is too large.'], [true, true]);
  r = await req('POST', '/drive-link', pairH, big(2));
  check('/drive-link: a 2 MB body is refused', [r.status, r.json && r.json.error], [413, 'That request is too large.']);
  r = await req('POST', '/piece', pairH, big(41));
  check('/piece: 41 MB is refused', [r.status, r.json && r.json.error], [413, 'That request is too large.']);
  check('the real /piece route points at the Drive root', /driveRoot: 'G:\\\\Shared drives',\r?\n  driveLink/.test(fs.readFileSync(path.join(__dirname, '..', 'helper', 'routes.js'), 'utf8')), true);

  /* Task 10 security fixes */
  const { hasPaperworkWord } = require('../assets/js/drive-rules.js');
  check('label: the cut never leaves a paperwork word behind', hasPaperworkWord(safeLabel('x'.repeat(74) + ' Offering')), false);
  // a junction inside the job folder must not carry a new folder or a move outside it
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-outside-'));
  ROWS.p7 = { id: 'p7', drive_folder: 'GVC - New Jersey/7 Example St', label: '7 Example St', market: 'NJ', core: { address: '7 Example St' } };
  fs.mkdirSync(job('7 Example St'));
  fs.symlinkSync(outside, path.join(job('7 Example St'), 'Marketing'), 'junction');
  check('a Marketing junction is refused', await piece({ propertyId: 'p7', tool: 'showsheet', state: S('7 Example St') }, cfgP).then(() => null, e => e.status), 403);
  check('…and nothing is made outside the job', fs.readdirSync(outside), []);
  ROWS.p8 = { id: 'p8', drive_folder: 'GVC - New Jersey/8 Example St', label: '8 Example St', market: 'NJ', core: { address: '8 Example St' } };
  const sh8 = path.join(job('8 Example St'), 'Marketing', 'Showsheet');
  fs.mkdirSync(sh8, { recursive: true });
  const old8 = path.join(sh8, 'Showsheet - 8 Example St - 2026-10-01.pdf');
  fs.writeFileSync(old8, 'x'.repeat(10));
  fs.symlinkSync(outside, path.join(sh8, 'Archive'), 'junction');
  const st8 = fs.statSync(old8);
  DOCS.p8 = { output: { path: 'Marketing/Showsheet/' + path.basename(old8), size: 10, modified: st8.mtime.toISOString(), via: 'helper' },
    outputs: [{ path: 'Marketing/Showsheet/' + path.basename(old8), size: 10, modified: st8.mtime.toISOString(), via: 'helper' }] };
  out = await piece({ propertyId: 'p8', tool: 'showsheet', state: S('8 Example St') }, cfgP);
  check('an Archive junction leaves the older file in place', [!!out.archived.left, fs.existsSync(old8), fs.readdirSync(outside)], [true, true, []]);
  // a body sent in pieces with no length, over the limit and never ending, is cut off
  const cut = await new Promise(resolve => {
    const q = http.request({ host: '127.0.0.1', port: server.address().port, method: 'POST', path: '/drive-link', headers: pairH });
    const t = setTimeout(() => { q.destroy(); resolve('still open'); }, 8000);
    q.on('response', rs => { rs.resume(); clearTimeout(t); resolve('answered ' + rs.statusCode); q.destroy(); });
    q.on('error', () => { clearTimeout(t); resolve('cut off'); });
    const chunk = Buffer.alloc(256 * 1024, 120);
    let n = 0;
    (function more() { if (q.destroyed || n++ > 400) return; q.write(chunk, () => setImmediate(more)); })();
  });
  check('an endless body over the limit is cut off', cut === 'still open' ? cut : 'ended', 'ended');

  /* the start-up line names every daily job that is switched on, and only those */
  const { dailyJobsLine } = require('../helper/server.js');
  check('daily jobs line: the always-on jobs only', dailyJobsLine({}, {}),
    'Daily jobs on: DE 7:00, scan 2:00, backup 2:30, facts backup 2:45; Asana off until its token is in the config; the Sunday email off until node helper/mail/sign-in.js.');
  check('daily jobs line: everything on', dailyJobsLine({ asanaToken: 't', driveFollowsNames: true }, { budget: true, calendar: true, mail: true }),
    'Daily jobs on: DE 7:00, scan 2:00, backup 2:30, facts backup 2:45, Asana every 30 minutes (full 3:00, People 3:15), edits to Asana every minute, the pipeline read 4:30, the track record 4:45, the budget read hourly, the calendar read once an hour, Drive following Asana renames every minute, the Sunday email 18:00.');

  check('daily jobs line: the team\'s weekly emails are named only when they are on', [dailyJobsLine({}, { teamWeekly: true }).includes('the team\'s weekly emails Sundays 18:00 New York'), dailyJobsLine({}, { mail: true }).includes('team')], [true, false]);
  check('daily jobs line: the leads read is named only when the key file exists', [dailyJobsLine({}, { leads: true }).includes('the leads read 5:00 (counts only)'), dailyJobsLine({}, {}).includes('leads')], [true, false]);
  {
    const { leadsJobs, leadsReady } = require('../helper/runner.js');
    const noKey = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-nokey-')), withKey = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-key-'));
    fs.writeFileSync(path.join(withKey, 'fub.json'), '{"apiKey":"k"}');
    const { newsletterJobs } = require('../helper/runner.js');
    const both = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-both-')); ['fub.json', 'mailerlite.json'].forEach(f => fs.writeFileSync(path.join(both, f), '{}'));
    check('the newsletter job exists only when both key files do, and the start line names it only when it is on', [noKey, withKey, both].map(home => Object.keys(newsletterJobs({ home }))).concat([dailyJobsLine({}, { newsletter: true }).includes('the newsletter sign-ups 5:20'), dailyJobsLine({}, {}).includes('newsletter')]), [[], [], ['newsletter'], true, false]);
    check('the leads job exists only when fub.json exists in the helper\'s home (checked by name)', [leadsReady({ home: noKey }), leadsReady({ home: withKey }), Object.keys(leadsJobs({ home: noKey }, {})), Object.keys(leadsJobs({ home: withKey }, {}))], [false, true, [], ['leads']]);
  }

  {
    const { pipelineJobs, closingsJobs, createRunner } = require('../helper/runner.js');
    check('the closings job exists only with the Asana token', [Object.keys(closingsJobs({ home: os.tmpdir() }, {})), Object.keys(closingsJobs({ asanaToken: 't', home: os.tmpdir() }, {}))], [[], ['closings']]);
    check('the pipeline job exists only with the Asana token, and needs no other switch', [Object.keys(pipelineJobs({ home: os.tmpdir() }, {})), Object.keys(pipelineJobs({ asanaToken: 't', home: os.tmpdir() }, {}))], [[], ['pipeline']]);
    const ran = [], r = createRunner({ jobs: { pipeline: async () => { ran.push('pipeline'); return { ok: true }; } }, last: {} });
    await r.tick(new Date(2026, 9, 20, 8, 0, 0));
    check('the runner runs the pipeline job when it is due, and records it', [ran, r.lastRuns().pipeline && r.lastRuns().pipeline.ok], [['pipeline'], true]);
  }

  check('bound to loopback', server.address().address, '127.0.0.1');
  server.close();

  if (failures.length) {
    console.log(pass + ' passed, ' + failures.length + ' failed\n');
    failures.forEach(f => console.log('  FAIL ' + f));
    process.exit(1);
  }
  console.log(pass + ' passed');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
