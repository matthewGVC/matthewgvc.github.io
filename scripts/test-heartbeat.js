/* node scripts/test-heartbeat.js: Matt is told once when a job stops, once when it works again, and once when the desktop app is back
   (helper/heartbeat.js, the runner's part in helper/runner.js); what GitHub's watch does with the database's answer
   (.github/workflows/watch.yml); helper_pulse() (supabase/migrations/0060_heartbeat.sql); and the database's clock, which starts that watch (0063). Nothing is sent and nothing live is read. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const H = require('../helper/heartbeat.js'), { createRunner } = require('../helper/runner.js'), { SENDER } = require('../helper/mail/gmail.js');
const JOB_NAMES = require('../helper/schedule.js').TIMES;
let pass = 0, fail = 0;
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log(name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); } };
const MIN = 60000, HOUR = 60 * MIN, T0 = Date.UTC(2027, 0, 5, 17, 0);
const bad = t => ({ at: new Date(t).toISOString(), ok: false, error: '12 Private Rd broke it' }), good = t => ({ at: new Date(t).toISOString(), ok: true });
const setup = o => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-beat-')), sent = [], rows = [], x = { t: T0, down: false, ready: true };
  const make = () => H.createHeartbeat(Object.assign({ home, now: () => x.t, log: () => {}, fetch: async () => { x.asked = (x.asked || 0) + 1; if (!x.state) throw new Error('offline'); return { json: async () => ({ state: x.state }) }; }, mail: { ready: () => x.ready, send: async m => { if (x.down) throw new Error('down'); sent.push(m); } },
    client: { upsert: async (t, r) => { rows.push([t, r[0].kind, r[0].ok, r[0].detail]); }, rpc: async f => { if (f !== 'watch_clock' || !x.clock) throw new Error('no such function'); return x.clock; } } }, o));
  return { home, sent, rows, x, make };
};

(async () => {
  {   // the stop at 50 emails or notices in an hour (0077): Matt is emailed once
    const row = { id: 7, job: 'the name fix', stop: true, told_at: null, cleared_at: null }, told = [], s = setup();
    const client = { upsert: async () => {}, select: async () => [Object.assign({}, row)], rpc: async (f, a) => { if (f !== 'told_stop') throw new Error('no such function'); told.push(a.p_id); return true; } };
    const b = H.createHeartbeat({ home: s.home, now: () => s.x.t, log: () => {}, fetch: async () => { throw new Error('offline'); }, mail: { ready: () => true, send: async m => { s.sent.push(m); } }, client });
    await b.beat({}); s.x.t += 11 * MIN; await b.beat({});
    check('automatic changes stopped: one email, to Matt alone, naming the job and the way on', [s.sent.map(m => [m.to, m.subject]), /the name fix/.test(s.sent[0].html) && /Start them again/.test(s.sent[0].html), told[0]], [[[SENDER, 'Workspace: automatic changes have stopped']], true, 7]);
    row.id = 8; s.x.t += 11 * MIN; await b.beat({}); check('a second stop is its own email', s.sent.length, 2);
    row.cleared_at = 'x'; row.id = 9; s.x.t += 11 * MIN; await b.beat({}); check('one Matt has cleared is not', s.sent.length, 2);
  }
  {
    const s = setup(), h = s.make();
    await h.beat({}); check('the first beat: a row, no email', [s.rows, s.sent.length], [[['sync_state', 'heartbeat', true, 'running']], 0]);
    s.x.t += MIN; await h.beat({}); check('a minute later: nothing more', s.rows.length, 1);
    s.x.t += 10 * MIN; await h.beat({ backup: bad(s.x.t) });
    check('a nightly job fails: one email, to Matt alone, naming the job and not what was in it', [s.sent.map(m => [m.to, m.subject]), /Private/.test(s.sent[0].html), s.rows[1]], [[[SENDER, 'Workspace: the nightly backup isn\'t working']], false, ['sync_state', 'heartbeat', false, 'failing: backup']]);
    for (let i = 0; i < 200; i++) { s.x.t += 5 * MIN; await h.beat({ backup: bad(s.x.t) }); }
    check('and only one, however long it lasts', s.sent.length, 1);
    s.x.t += MIN; await s.make().beat({ backup: bad(s.x.t) }); check('a restart doesn\'t send it again', s.sent.length, 1);
    const h2 = s.make();
    s.sent.length = 0; s.rows.length = 0; await s.make().beat({ backup: bad(s.x.t) });
    // the app runs all day: keep the silence out of this one
    const quietly = async r => { for (let i = 0; i < 24; i++) { s.x.t += HOUR; await h2.beat({ backup: r }); } };
    await quietly(good(1)); check('one good night isn\'t over yet', s.sent.length, 0);
    await quietly(bad(2)); await quietly(good(3)); await quietly(bad(4)); check('failing every other night: still the one email', s.sent.length, 0);
    await quietly(good(5)); await quietly(good(6)); check('two good nights running: one more', s.sent.map(m => m.subject), ['Workspace: the nightly backup is working again']);
    await quietly(bad(7)); check('a new failure is a new email', s.sent.length, 2);
    await quietly(good(8)); await quietly(good(9));
    await quietly(Object.assign(good(10), { warnings: ['a table lost most of its rows'] }));
    check('a backup that finished with something to say is told too', [s.sent.length, /Not working: part of the nightly backup/.test(s.sent[3].html), /lost most/.test(s.sent[3].html)], [4, true, false]);
    s.x.t += HOUR; await h2.beat({}, ['asana']); check('a job switched off since is forgotten, its email with it', JSON.parse(fs.readFileSync(path.join(s.home, H.FILE), 'utf8')).failing.backup, undefined);
  }
  {
    const s = setup(), h = s.make(), stop = why => Object.assign(bad(s.x.t), { error: why });
    await h.beat({ site: stop('The team website was not updated: these are waiting to be published: a new blog post (spring news). A person has to look at them first (code 1a2b3c4d).') });
    check('the website\'s update says what is waiting and how to say yes, without its code', [s.sent.length, /a new blog post \(spring news\)/.test(s.sent[0].html), /publish it only if I say yes/.test(s.sent[0].html), /1a2b3c4d/.test(s.sent[0].html), /Not working/.test(s.sent[0].html)], [1, true, true, false, false]);
    s.x.t += 11 * MIN; await h.beat({ site: stop('The team website was not updated: these are waiting to be published: a new blog post (spring news). A person has to look at them first (code 1a2b3c4d).') }); check('...once', s.sent.length, 1);
    s.x.t += 11 * MIN; await h.beat({ site: stop('10 homes would come off') }); check('...and again when the reason is a new one', [s.sent.length, /10 homes would come off/.test(s.sent[1].html)], [2, true]);
    s.x.t += 11 * MIN; await s.make().beat({ site: stop('10 homes would come off') }); check('...but not after a restart', s.sent.length, 2);
  }
  {
    const s = setup(), h = s.make();
    const from = s.x.t; for (; s.x.t < from + 115 * MIN; s.x.t += MIN) await h.beat({ asana: bad(from) });
    check('a job that runs all day: a bad spell under two hours is not an email', s.sent.length, 0);
    await h.beat({ asana: good(s.x.t) }); check('nor is its end', s.sent.length, 0);
    const again = s.x.t; for (; s.x.t < again + 5 * HOUR; s.x.t += MIN) await h.beat({ asana: bad(s.x.t), asanaWrite: bad(s.x.t) });
    check('two hours of nothing else: one email for both', s.sent.map(m => m.subject), ['Workspace: reading Asana and 1 more aren\'t working']);
  }
  {
    const s = setup(); await s.make().beat({});
    s.x.t += 90 * MIN; await s.make().beat({}); check('a short restart is not an outage', s.sent.length, 0);
    s.x.t += 9 * HOUR; const h = s.make(); await h.beat({}); s.x.t += MIN; await h.beat({});
    check('back after a long silence: one email', s.sent.map(m => m.subject), ['Workspace: the desktop app is running again']);
  }
  {
    const s = setup(); let h = s.make(); await h.beat({});
    s.x.down = true; s.x.t += 11 * MIN; await h.beat({ backup: bad(s.x.t) }); s.x.t += 11 * MIN; await h.beat({ backup: bad(s.x.t) });
    check('an email that can\'t go is said in the row, so GitHub\'s watch tells him', s.rows[s.rows.length - 1], ['sync_state', 'heartbeat', false, 'unsent']);
    s.x.t += MIN; h = s.make(); s.x.down = false; await h.beat({ backup: bad(s.x.t) });
    check('and goes when it can, once, through a restart', s.sent.map(m => m.subject), ['Workspace: the nightly backup isn\'t working']);
    for (let i = 0; i < 30; i++) { s.x.t += 5 * MIN; await h.beat({ backup: bad(s.x.t) }); }
    check('no second one, and no false "running again"', [s.sent.length, s.rows[s.rows.length - 1][3]], [1, 'failing: backup']);
  }
  {
    let off = false;
    const s2 = setup({ client: { upsert: async (t, r) => { if (off) throw new Error('offline'); } } }), h = s2.make(); await h.beat({});
    off = true; for (let i = 0; i < 24; i++) { s2.x.t += 10 * MIN; await h.beat({}); } off = false; s2.x.t += 10 * MIN; await h.beat({}); s2.x.t += 10 * MIN; await h.beat({});
    check('four hours without the internet, the app running: said once when it is back', s2.sent.map(m => m.subject), ['Workspace: the desktop app is running again']);
  }
  {
    const s = setup(), h = s.make(); await h.beat({ asana: bad(s.x.t) }); s.x.t += 9 * HOUR; const h2 = s.make(); await h2.beat({ asana: bad(s.x.t) });
    check('a blip, the PC off all night, another blip: only the return is told', s.sent.map(m => m.subject), ['Workspace: the desktop app is running again']);
  }
  {
    const s = setup(), h = s.make(); await h.beat({}); s.x.t += 24 * HOUR; await h.beat({}); s.x.t -= 24 * HOUR; const n = s.rows.length;
    s.x.t += 11 * MIN; await h.beat({}); s.x.t += 11 * MIN; await h.beat({}); check('a clock that ran a day fast, put right: the rows go on', s.rows.length - n, 2);
  }
  {
    const s = setup({ wait: 50, client: { upsert: () => new Promise(() => {}) } }), at = Date.now(); await s.make().beat({});
    check('a database that never answers doesn\'t hold the jobs up', Date.now() - at < 2000, true);
  }
  {
    const s = setup({ client: { upsert: async () => { throw new Error('offline'); } } }); let threw = false;
    try { await s.make().beat({ backup: bad(T0) }); } catch (e) { threw = true; }
    check('a database that can\'t be reached never stops the jobs, and the email still goes', [threw, s.sent.length], [false, 1]);
    fs.writeFileSync(path.join(s.home, H.FILE), '{ not json'); await s.make().beat({}); check('a broken memory file starts afresh', JSON.parse(fs.readFileSync(path.join(s.home, H.FILE), 'utf8')).failing, {});
  }
  {
    const s = setup(), h = s.make(); await h.beat({}); s.x.t += HOUR; await h.beat({});
    check('GitHub is asked once a day about its check; no answer is not an alarm', [s.x.asked, s.sent.length], [1, 0]);
    s.x.state = 'active'; s.x.t += 24 * HOUR; await s.make().beat({}); s.sent.length = 0;
    s.x.state = 'disabled_inactivity'; s.x.t += MIN; await s.make().beat({}); s.x.t += MIN; await s.make().beat({});
    check('switched off: told once', s.sent.filter(m => /GitHub/.test(m.html)).length, 1);
  }
  {
    const s = setup(), said = [], h = s.make(), h2 = H.createHeartbeat; let one = null;
    const day = async w => { s.x.clock = w; for (let i = 0; i < 24; i++) { s.x.t += HOUR; await one.beat({}); } };
    one = h2({ home: s.home, now: () => s.x.t, log: m => said.push(m), fetch: async () => { throw new Error('offline'); }, mail: { ready: () => true, send: async m => { s.sent.push(m); } }, client: { upsert: async () => {}, rpc: async () => s.x.clock, schemaShut: async n => { if (n !== 'extensions' || s.x.shut === undefined) throw new Error('no answer'); return s.x.shut; } } });
    await day('ok'); await day('off'); await day('waiting'); check('the outside check\'s clock is well, switched off on purpose, or waiting for its first token: no email', s.sent.length, 0);
    for (let i = 0; i < 5; i++) await day('no token');
    check('its token is missing: one email, however many days it lasts, and the word is in the log', [s.sent.map(m => m.subject), said.includes('heartbeat: the outside check\'s clock says: no token')], [['Workspace: the outside check that emails you when this PC is off (it may need a new GitHub token) isn\'t working'], true]);
    await day('ok'); await day('ok'); await day('ok'); check('and one when it works', s.sent.length, 2);
    await day('refused'); await day('expiring'); check('refused, then about to run out: one more', s.sent.length, 3);
    await day('off'); check('switched off while it was failing: forgotten, no email', [s.sent.length, JSON.parse(fs.readFileSync(path.join(s.home, H.FILE), 'utf8')).failing], [3, {}]);
    s.sent.length = 0; s.x.shut = true; await day('off'); await day('waiting'); check('the web caller is out of reach: no email', s.sent.length, 0);
    s.x.shut = false; await day('off'); await day('off'); check('`extensions` is opened to the API: one email', s.sent.map(m => /a lock on the database/.test(m.subject)), [true]);
    s.x.shut = true; await day('off'); await day('off'); await day('open'); await day('open'); check('shut again; then a function lets it out: one each', s.sent.length, 3); s.sent.length = 3;
    s.x.clock = undefined; await h.beat({}); check('a database without the clock says nothing', s.sent.length, 3);
  }
  check('every scheduled job has plain words', Object.keys(JOB_NAMES).concat(['asanaFull', 'people', 'factsBackup', 'leads', 'newsletter', 'site', 'pipeline', 'closings', 'asana', 'asanaWrite', 'asanaEvents', 'driveFollow', 'budget', 'calendar', 'weekly', 'teamWeekly']).filter(k => H.nameOf(k) === k), []);

  { const bad = at => ({ weekly: { at, ok: false, error: 'x' } }), good = at => ({ weekly: { at, ok: true } }), t0 = Date.parse('2026-12-21T01:00:00Z'), iso = d => new Date(t0 + d * 864e5).toISOString();
    const a = H.decide({}, bad(iso(0)), t0, ['weekly']), b = H.decide(a.state, good(iso(7)), t0 + 7 * 864e5, ['weekly']);
    check('a Sunday email that failed: told at once, and over the next Sunday it goes', [a.broke.length, b.back, Object.keys(b.state.failing)], [1, ['weekly'], []]); }

  // ---------- the runner: a beat each tick, and one log line when a job's luck changes ----------
  {
    const said = [], real = console.log, beats = []; let broken = true;
    const r = createRunner({ last: { de: new Date(), scan: new Date(), backup: new Date() }, beat: async x => beats.push(x), jobs: { asana: async () => { if (broken) throw new Error('no net'); }, asanaWrite: async () => null } });
    console.log = m => said.push(m);
    try { for (let i = 0; i < 3; i++) await r.tick(new Date(Date.now() + i * 31 * MIN)); broken = false; for (let i = 3; i < 5; i++) await r.tick(new Date(Date.now() + i * 31 * MIN)); } finally { console.log = real; }
    check('the runner beats each tick with what it knows', [beats.length, beats[1].asana.ok, beats[4].asana.ok], [5, false, true]);
    let day = 0; const daily = createRunner({ last: { de: new Date(), scan: new Date(), backup: new Date(), site: new Date(0) }, jobs: { site: async () => { if (!day++) throw new Error('stopped'); return { ok: true, skipped: 'Already run today.' }; } } });
    console.log = () => {}; try { await daily.tick(new Date()); await daily.tick(new Date(Date.now() + 24 * HOUR)); } finally { console.log = real; }
    check('a run that only says its day is done isn\'t a good run, so nothing reads as working again', [day, daily.lastRuns().site.ok], [2, false]);
    { // a job that failed, then was switched off: the runner stops naming it, so its failure is forgotten and a new one is told
      let on = true; const names = [], j = createRunner({ last: { de: new Date(), scan: new Date(), backup: new Date(), accounts: new Date(0) }, beat: async (x, n) => names.push([!!x.accounts, n.indexOf('accounts') !== -1]),
        jobs: { accounts: async () => { if (on) throw new Error('stopped'); return { held: true, off: true }; } } });
      console.log = () => {}; try { for (let i = 0; i < 4; i++) { if (i === 1) on = false; await j.tick(new Date(Date.now() + i * 24 * HOUR)); if (i === 2) on = true; } } finally { console.log = real; }
      check('switched off after a failure: no longer named, until it runs again', names, [[false, true], [true, true], [false, false], [false, false]]);
      check('...and what isn\'t named is forgotten, so it can be told again', H.decide({ tick: T0, failing: { accounts: { since: T0, told: true } } }, {}, T0 + MIN, []).state.failing, {});
    }
    check('and logs the change, not each minute', said.map(m => m.replace(/^.*?(asana .*)$/, '$1')), ['asana failed: no net', 'asana works again']);
  }

  // ---------- GitHub's watch: its own script, with curl stood in for ----------
  {
    const yml = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'watch.yml'), 'utf8').replace(/\r\n/g, '\n');
    const body = yml.slice(yml.indexOf('        run: |\n') + 15, yml.indexOf('      - if: always()')).split('\n').map(l => l.slice(10)).join('\n');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-watch-')), at = f => path.join(dir, f), has = f => fs.existsSync(at(f));
    // GitHub stood in for: 'open' is there while the issue is; 'refuse' makes it say no to one kind of call; every call is kept
    const GH = `gh() { echo "$*" >> calls; case "$*" in *PATCH*) k=close;; */comments*) k=say;; *POST*) k=make;; *) k=look;; esac
      [ "$(cat refuse 2>/dev/null)" = $k ] && return 1
      case $k in look) if [ -e open ]; then echo 7; fi;; close) rm -f open;; make) touch open; cat who 2>/dev/null || echo matthewGVC;; esac; }`;
    // what one run did: M made an issue, A added a comment, C closed one, ! failed
    const step = (answer, o) => {
      o = o || {}; ['calls', 'refuse', 'who'].forEach(f => fs.rmSync(at(f), { force: true }));
      if (o.refuse) fs.writeFileSync(at('refuse'), o.refuse); if (o.who !== undefined) fs.writeFileSync(at('who'), o.who);
      const r = spawnSync('bash', ['-eo', 'pipefail', '-c', 'sleep() { :; }\ncurl() { ' + answer + '; }\n' + GH + '\n' + body], { cwd: dir, encoding: 'utf8', env: Object.assign({}, process.env, { GITHUB_REPOSITORY: 'o/r', TEST: o.test ? 'true' : '', EVENT: o.event || 'workflow_dispatch' }) });
      const calls = has('calls') ? fs.readFileSync(at('calls'), 'utf8') : ''; step.calls = calls;
      return (/POST \S+\/issues -f/.test(calls) ? 'M' : '') + (/POST \S+\/7\/comments/.test(calls) ? 'A' : '') + (/PATCH/.test(calls) ? 'C' : '') + (r.status ? '!' : '');
    };
    const bashNow = () => +spawnSync('bash', ['-c', 'date +%s'], { encoding: 'utf8' }).stdout;   // the script reads the PC's own clock, whatever clock this test is given
    const OK = 'echo \'"ok"\'', QUIET = 'echo \'"quiet"\'', MAIL = 'echo \'"mail"\'', NONE = 'return 7', PAGE = 'echo "<html>no</html>"';
    const run = list => list.map(a => step(a)), fresh = () => ['told', 'open'].forEach(f => fs.rmSync(at(f), { force: true }));
    check('ok, then quiet: one issue, however long it lasts; closed when it is back; the next stop is a new one', run([OK, QUIET, QUIET, QUIET, OK, OK, QUIET]), ['', 'M', '', '', 'C', '', 'M']);
    fresh(); check('emails stuck, then a real stop: still the one issue', run([OK, MAIL, MAIL, QUIET, OK]), ['', 'M', '', '', 'C']);
    fresh(); check('no answer, or an error page, once: nothing; twice running: one issue', run([NONE, OK, PAGE, NONE, NONE, OK]), ['', '', '', 'M', '', 'C']);
    fresh(); check('no answer, then quiet: one issue; quiet, then no answer: nothing more', run([NONE, QUIET, NONE, QUIET, OK]), ['', 'M', '', '', 'C']);
    fresh(); step(QUIET); fs.rmSync(at('open')); check('closed by hand while the app is still off: not opened again', run([QUIET, QUIET, OK]), ['', '', '']);
    fresh(); step(MAIL); fs.rmSync(at('open')); check('...nor after a run that got no answer', run([NONE, MAIL, NONE, OK]), ['', '', '', '']);
    fresh(); step(QUIET); fs.rmSync(at('told')); check('what the last run saw is lost: never a second issue, one comment at most', run([QUIET, QUIET]), ['A', '']);
    fresh(); check('GitHub\'s own timetable leaves stuck emails to the database, and a stop after one is told; it still sees a stop, and an end', [step(OK), step(MAIL, { event: 'schedule' }), step(QUIET, { event: 'schedule' }), step(MAIL, { event: 'schedule' }), step(OK, { event: 'schedule' })], ['', '', 'M', '', 'C']);
    fresh(); step(NONE); fs.writeFileSync(at('told'), 'none ' + (bashNow() - 11 * 3600)); check('no answer now and eleven hours ago: told', step(NONE), 'M');
    fresh(); step(NONE); fs.writeFileSync(at('told'), 'none ' + (bashNow() - 23 * 3600)); check('...and a day ago: not yet, but again is', run([NONE, NONE]), ['', 'M']);
    fresh(); fs.writeFileSync(at('told'), 'quiet\n'); fs.writeFileSync(at('open'), ''); check('what a run before this change kept is still read', run([QUIET, OK]), ['', 'C']);
    fresh(); check('GitHub refuses the issue: that run fails, and the next one tries again', [step(QUIET, { refuse: 'make' }), step(QUIET), step(QUIET)], ['M!', 'M', '']);
    fresh(); check('GitHub won\'t say what is open: that run fails, nothing is opened blind', [step(QUIET, { refuse: 'look' }), step(QUIET)], ['!', 'M']);
    check('it can\'t be closed: that run passes, and the next one closes it', [step(OK, { refuse: 'close' }), has('open'), step(OK), has('open')], ['C', true, 'C', false]);
    fresh(); step(QUIET); step(OK, { refuse: 'close' });
    check('it couldn\'t be closed, and the app stops again: told by a comment on the same issue, once', run([QUIET, QUIET, OK, QUIET]), ['A', '', 'C', 'M']);
    fresh(); step(MAIL); step(OK, { refuse: 'close' }); check('...also when a run between got no answer', run([NONE, QUIET, QUIET]), ['', 'A', '']);
    fresh(); step(QUIET); step(OK, { refuse: 'close' }); check('...and tried again when GitHub refuses the comment', [step(QUIET, { refuse: 'say' }), step(QUIET), step(QUIET)], ['A!', 'A', '']);
    fresh(); check('opened, but assigned to nobody: that run fails, and there is still one issue', [step(QUIET, { who: '' }), step(QUIET), step(QUIET)], ['M!', 'A', '']);
    fresh(); check('the test: an issue while all is well, and the next run closes it', [step(OK, { test: true }), step(OK), step(OK)], ['M', 'C', '']);
    fresh(); step(QUIET); const made = step.calls.split('\n').find(l => /POST/.test(l));
    check('the issue goes to matthewGVC alone, and says nothing about the team, a listing or the app', made, 'api -X POST repos/o/r/issues -f title=Workspace check: please look at the PC -f assignees[]=matthewGVC -f body=The check needs a look: is the PC on and signed in? This closes by itself when the check passes again. --jq .assignees[].login');
    check('it looks only at issues it opened itself, under its own title', [/issues\?state=open&creator=github-actions%5Bbot%5D/.test(step.calls), step.calls.includes('select(.title == "Workspace check: please look at the PC")')], [true, true]);
    check('GitHub hands it its own pass, and whether this is the test', [yml.includes('GH_TOKEN: ${{ github.token }}'), yml.includes('TEST: ${{ inputs.test }}')], [true, true]);
    const pub = require('fs').readFileSync(path.join(__dirname, '..', 'assets', 'js', 'supabase-config.js'), 'utf8');
    check('it uses the site\'s own public address and key, no secret, and may touch nothing but issues', [pub.includes(yml.match(/https:\/\/[a-z]+\.supabase\.co/)[0]), pub.includes(yml.match(/sb_publishable_[\w-]+/)[0]), /secrets\./.test(yml), /\npermissions:\n  issues: write\nconcurrency/.test(yml)], [true, true, false, true]);
  }

  // ---------- helper_pulse() ----------
  {
    const { PGlite } = require('@electric-sql/pglite'), db = new PGlite(), read = f => fs.readFileSync(path.join(__dirname, '..', 'supabase', f), 'utf8');
    await db.exec('create role anon nologin; create role authenticated nologin; create table public.sync_state (kind text primary key, checked_at timestamptz not null, ok boolean not null, detail text); alter table public.sync_state enable row level security; grant usage on schema public to anon;');
    const file = fs.readdirSync(path.join(__dirname, '..', 'supabase', 'migrations')).find(f => /_heartbeat\.sql$/.test(f));
    for (let i = 0; i < 2; i++) await db.exec(read('migrations/' + file));
    const ask = async (age, detail) => { await db.exec('delete from public.sync_state'); if (age) await db.query("with x as (select set_config('session_replication_role', 'replica', false)) insert into public.sync_state select 'heartbeat', now() - $1::interval, true, $2 from x", [age, detail || 'running']);
      await db.exec('set role anon'); const r = (await db.query('select public.helper_pulse() p')).rows[0].p, n = await db.query('select count(*)::int n from public.sync_state').then(x => x.rows[0].n, () => 0); await db.exec('reset role'); return [r, n]; };
    check('nobody signed in hears ok or quiet, and reads no row', [await ask('10 minutes'), await ask('119 minutes'), await ask('121 minutes'), await ask('5 minutes', 'unsent'), await ask('5 minutes', 'failing: backup'), await ask(null)],
      [['ok', 0], ['ok', 0], ['quiet', 0], ['mail', 0], ['ok', 0], ['quiet', 0]]);
    await db.exec("set session_replication_role = 'origin'; insert into public.sync_state values ('heartbeat', '2020-01-01', true, 'running'), ('de', '2020-01-01', true, 'x') on conflict (kind) do update set checked_at = excluded.checked_at");
    check('the row\'s time is the database\'s own, and no other row\'s is touched', (await db.query("select kind, checked_at > now() - interval '1 minute' f from public.sync_state order by 1")).rows.map(x => [x.kind, x.f]), [['de', false], ['heartbeat', true]]);

    // ---------- the clock (0063), with the vault, the web caller and the roles stood in for ----------
    const clock = fs.readdirSync(path.join(__dirname, '..', 'supabase', 'migrations')).find(f => /_watch_clock\.sql$/.test(f)), PASS = 'github_pat_STANDIN';
    await db.exec(`create schema vault; create table vault.decrypted_secrets (name text, decrypted_secret text); create table vault.secrets (name text);
      alter default privileges in schema public grant all on functions to anon, authenticated;
      create schema cron; create table cron.job (jobid serial, jobname text unique, schedule text, command text); create table cron.job_run_details (jobid int, end_time timestamptz);
      create function cron.schedule(a text, b text, c text) returns int language sql as $$ insert into cron.job (jobname, schedule, command) values (a, b, c) on conflict (jobname) do update set schedule = b, command = c returning jobid $$;
      create function cron.unschedule(i int) returns boolean language sql as $$ delete from cron.job where jobid = i returning true $$;
      create function public.member_role() returns text language sql stable as $$ select nullif(current_setting('test.role', true), '') $$;`);
    for (let i = 0; i < 2; i++) await db.exec(read('migrations/' + clock));
    const one = async (q, p) => Object.values((await db.query(q, p)).rows[0])[0];
    const jobs = (await db.query('select jobname, schedule, command from cron.job order by jobname')).rows;
    check('the timer: every 15 minutes, once each however often this runs', [jobs.map(j => j.jobname), jobs[0].schedule, jobs[0].command], [['watch-clock', 'watch-clock-diary'], '7,22,37,52 * * * *', 'select watch.tick()']);
    await db.exec("insert into cron.job (jobname) values ('someone else'); insert into cron.job_run_details select jobid, now() - interval '8 days' from cron.job; insert into cron.job_run_details select jobid, now() from cron.job");
    await db.exec(jobs[1].command); check('its diary keeps a week, and nobody else\'s is touched', await one('select count(*)::int from cron.job_run_details'), 4);
    const sql = read('migrations/' + clock), undo = read('undo/' + clock.slice(0, 4) + '_undo.sql');
    check('the add-ons: each only when it isn\'t there, noted, and the undo takes away only those', [/installed_version is null/.test(sql), /array\['http', 'pg_cron'\]/.test(sql), /added = added \|\| a/.test(sql), /'pg_cron' = any\(mine\).*not exists \(select 1 from cron\.job\).*drop extension if exists pg_cron'/.test(undo), /'http' = any\(mine\).*drop extension if exists http'/.test(undo)], [true, true, true, true, true]);
    await db.exec(`create schema extensions; create type extensions.http_header as (field varchar, value varchar);
      create type extensions.http_request as (method varchar, uri varchar, headers extensions.http_header[], content_type varchar, content varchar);
      create function extensions.http_header(field varchar, value varchar) returns extensions.http_header language sql as $$ select $1, $2 $$;
      create function extensions.http_set_curlopt(a varchar, b varchar) returns boolean language plpgsql as $$ begin if a <> 'CURLOPT_TIMEOUT_MS' then raise exception 'an older build'; end if; return true; end $$;
      create table watch.calls (n serial, method text, uri text, headers text, body text); create table watch.answer (status int, until text);
      create function extensions.http(q extensions.http_request) returns table (status int, headers extensions.http_header[]) language plpgsql as $$ begin
        insert into watch.calls (method, uri, headers, body) values (q.method, q.uri, q.headers::text, q.content);
        if (select a.status from watch.answer a) = 0 then raise exception 'could not reach it with %', q.headers::text; end if;
        return query select a.status, array[row('GitHub-Authentication-Token-Expiration', a.until)::extensions.http_header] from watch.answer a; end $$;
      insert into watch.answer values (204, '2099-01-01 12:00:00 UTC');`);
    const beat = async (age, detail) => { await db.exec("set session_replication_role = 'replica'; delete from public.sync_state where kind = 'heartbeat'"); if (age) await db.query("insert into public.sync_state values ('heartbeat', now() - $1::interval, true, $2)", [age, detail || 'running']); await db.exec("set session_replication_role = 'origin'"); };
    const later = t => db.query("update watch.state set looked_at = looked_at - $1::interval, tried_at = tried_at - $1::interval, worked_at = worked_at - $1::interval", [t]);
    const word = async () => { await db.exec("set test.role = 'helper'; set role authenticated"); const w = await one('select public.watch_clock() w'); await db.exec("reset role; set test.role = ''"); return w; };
    // one look a quarter of an hour after the last: S started the check, - nothing
    const look = async (age, detail) => { await later('15 minutes'); await db.exec('delete from watch.calls'); await beat(age, detail); await db.exec('select watch.tick()'); return 'S'.repeat(await one('select count(*)::int from watch.calls')) || '-'; };
    const looks = async list => { const o = []; for (const a of list) o.push(await look.apply(null, [].concat(a))); return o; };
    check('it has only just begun: no fault yet', await word(), 'waiting'); await db.exec("update watch.state set began_at = now() - interval '2 hours'");
    check('it has never looked: the app hears that', await word(), 'stopped');
    check('no token yet: no call, no error, and the app hears why', [await looks(['5 minutes', '3 hours']), await word()], [['-', '-'], 'waiting']);
    await db.exec("update watch.state set began_at = now() - interval '8 days'"); check('...as a fault only after a week', await word(), 'no token');
    await db.exec('update watch.state set began_at = now()');
    await db.query("insert into vault.decrypted_secrets values ('github_watch', $1), ('something_else', 'x')", ['  ' + PASS + '\n']);
    check('the token arrives during a stop: started then', [await look('3 hours'), await word()], ['S', 'ok']);
    const call = (await db.query('select method, uri, headers, body from watch.calls')).rows[0];
    check('the one call: this repo\'s own check, on main, with the token trimmed', [call.method, call.uri, call.body, /Bearer github_pat_STANDIN[^\w\s]/.test(call.headers)], ['POST', 'https://api.github.com/repos/matthewGVC/matthewgvc.github.io/actions/workflows/watch.yml/dispatches', '{"ref":"main"}', true]);
    check('a stop is three starts in all, in case a run got no answer, however long it lasts; so is its end, in case one couldn\'t close the issue', await looks(['4 hours', '5 hours', null, '9 hours', '1 minute', '11 minutes', '5 minutes', '5 minutes']), ['S', 'S', '-', '-', 'S', 'S', 'S', '-']);
    check('a restart or a go-live, up to two hours: nothing', await looks(['30 minutes', '119 minutes', '1 minute']), ['-', '-', '-']);
    check('emails stuck at one look: nothing; at two: told; then a real stop is the same one', await looks([['5 minutes', 'unsent'], '5 minutes', ['5 minutes', 'unsent'], ['5 minutes', 'unsent'], '3 hours', '3 hours', '3 hours', '1 minute', '3 hours', '1 minute', '1 minute', '1 minute', '1 minute']), ['-', '-', '-', 'S', 'S', 'S', '-', 'S', 'S', 'S', 'S', 'S', '-']);
    await later('1 day'); check('once a day it is started anyway, which proves the token and closes what was left open; never on one stuck email', await looks([['5 minutes', 'unsent'], '5 minutes', '5 minutes']), ['-', 'S', '-']);
    await db.exec('update watch.answer set status = 401'); await later('1 day');
    check('the token has run out: tried once an hour, and the app hears', [await looks(['5 minutes', '5 minutes', '3 hours', '3 hours', '3 hours', '3 hours']), await word()], [['S', '-', '-', '-', 'S', '-'], 'refused']);
    await db.exec('update watch.answer set status = 0'); await later('1 hour');
    // a call that raises takes its own row back, but not its number
    const tries = async () => Number(await one('select last_value from watch.calls_n_seq')), before = await tries(); await looks(['3 hours', '3 hours']);
    check('GitHub can\'t be reached: tried again at each look, no error, and not yet a worry', [await tries() - before, await word()], [2, 'ok']);
    await db.exec("update watch.state set worked_at = now() - interval '49 hours'"); check('...but it is after two days', await word(), 'no answer');
    const kept = JSON.stringify((await db.query('select * from watch.state')).rows) + JSON.stringify(await one('select watch.github()'));
    check('a failed call leaves one word, never the token or the error', [kept.includes('no answer'), /STANDIN|Bearer|could not/.test(kept)], [true, false]);
    await db.exec('update watch.answer set status = 200'); check('GitHub is back: told then', [await look('3 hours'), await word()], ['S', 'ok']);
    await db.exec("update watch.answer set until = (now() + interval '10 days')::text"); await later('1 day'); await look('3 hours'); check('the token has under two weeks left', await word(), 'expiring');
    await db.exec("update watch.answer set until = 'nonsense'"); await later('1 day'); check('a date it can\'t read is no error', await look('3 hours'), 'S');
    await db.exec("update watch.state set began_at = now(), result = 'no token'"); check('a token that worked and is gone is a fault at once', await word(), 'no token'); await db.exec("update watch.state set result = 'ok'");
    await db.exec('update watch.state set is_on = false'); check('switched off: it does nothing, and says off', [await looks(['1 minute', '3 hours']), await word()], [['-', '-'], 'off']);
    await db.exec('update watch.state set is_on = true'); check('and on again', await look('1 minute'), 'S');
    await db.exec('delete from watch.calls'); check('the test, for the day it goes live', [await one('select watch.github(true)'), await one('select body from watch.calls')], ['ok', '{"ref":"main","inputs":{"test":"true"}}']);
    const opens = async (make, drop) => { await db.exec(make); const w = await word(); await db.exec(drop); return w; };
    check('a function of ours that uses the web caller, open to a signed-in person: said; closed to them, or only naming it in an address or a comment: not', [
      await opens('create function public.f() returns int language sql security definer as $$ select status from extensions.http(null::extensions.http_request) $$; grant execute on function public.f() to authenticated', 'select 1'),
      await opens('revoke execute on function public.f() from public, anon, authenticated', 'drop function public.f()'),
      await opens("create function public.g() returns text language sql as $$ select 'https://example.com (http)'::text $$", 'drop function public.g()'),
      await opens("create function public.g() returns int language plpgsql as $$ begin -- plain http (not https)\n return 1; end $$", 'drop function public.g()'),
      await opens('create function public.g() returns int language sql begin atomic select status from "extensions"."http"(null::extensions.http_request); end', 'drop function public.g()')], ['open', 'expiring', 'expiring', 'expiring', 'open']);
    await later('2 hours'); check('the timer has stopped: the app hears', await word(), 'stopped');
    // nobody signed in, whatever their role, and no stranger
    const TRY = ['select * from watch.state', 'select watch.github()', 'select watch.tick()', "update watch.state set is_on = false", 'select * from watch.calls', 'select * from vault.decrypted_secrets', 'select * from cron.job'];
    const shut = {};
    for (const who of ['anon', 'team', 'marketing', 'ops', 'admin', 'owner', 'helper']) {
      await db.exec(`set test.role = '${who === 'anon' ? '' : who}'; set role ${who === 'anon' ? 'anon' : 'authenticated'}`); let got = 0;
      for (const q of TRY) await db.query(q).then(() => got++, () => {});
      shut[who] = [got, await db.query('select public.watch_clock() w').then(x => x.rows[0].w, () => 'refused')]; await db.exec("reset role; set test.role = ''");
    }
    check('a stranger, an agent and every other sign-in: nothing of it opens, and only the desktop app hears how it is', shut, { anon: [0, 'refused'], team: [0, null], marketing: [0, null], ops: [0, null], admin: [0, null], owner: [0, null], helper: [0, 'stopped'] });
    await db.exec('drop table watch.calls, watch.answer; drop function extensions.http(extensions.http_request), extensions.http_header(varchar, varchar), extensions.http_set_curlopt(varchar, varchar); drop type extensions.http_request, extensions.http_header');   // the add-on's own, which goes with it
    for (let i = 0; i < 2; i++) await db.exec(read('undo/' + clock.slice(0, 4) + '_undo.sql').replace('delete from vault.secrets', 'delete from vault.decrypted_secrets'));
    check('the clock undone, twice over: the schema, the question and the token are gone, and nothing else in the vault', [await one("select count(*)::int from pg_namespace where nspname = 'watch'"), await db.query('select public.watch_clock()').then(() => 'there', () => 'gone'), await one('select string_agg(name, \',\') from vault.decrypted_secrets'), await one('select string_agg(jobname, \',\') from cron.job')], [0, 'gone', 'something_else', 'someone else']);

    await db.exec(read('undo/' + file.slice(0, 4) + '_undo.sql')); check('undone', await db.query('select public.helper_pulse()').then(() => 'there', () => 'gone'), 'gone');
  }
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
