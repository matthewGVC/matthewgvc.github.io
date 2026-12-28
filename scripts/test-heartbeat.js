/* node scripts/test-heartbeat.js: Matt is told once when a job stops, once when it works again, and once when the desktop app is back
   (helper/heartbeat.js, the runner's part in helper/runner.js); what GitHub's watch does with the database's answer
   (.github/workflows/watch.yml); and helper_pulse() (supabase/migrations/0060_heartbeat.sql). Nothing is sent and nothing live is read. */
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
    client: { upsert: async (t, r) => { rows.push([t, r[0].kind, r[0].ok, r[0].detail]); } } }, o));
  return { home, sent, rows, x, make };
};

(async () => {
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
  check('every scheduled job has plain words', Object.keys(JOB_NAMES).concat(['asanaFull', 'people', 'factsBackup', 'leads', 'newsletter', 'pipeline', 'closings', 'asana', 'asanaWrite', 'asanaEvents', 'driveFollow', 'budget', 'calendar', 'weekly', 'teamWeekly']).filter(k => H.nameOf(k) === k), []);

  // ---------- the runner: a beat each tick, and one log line when a job's luck changes ----------
  {
    const said = [], real = console.log, beats = []; let broken = true;
    const r = createRunner({ last: { de: new Date(), scan: new Date(), backup: new Date() }, beat: async x => beats.push(x), jobs: { asana: async () => { if (broken) throw new Error('no net'); }, asanaWrite: async () => null } });
    console.log = m => said.push(m);
    try { for (let i = 0; i < 3; i++) await r.tick(new Date(Date.now() + i * 31 * MIN)); broken = false; for (let i = 3; i < 5; i++) await r.tick(new Date(Date.now() + i * 31 * MIN)); } finally { console.log = real; }
    check('the runner beats each tick with what it knows', [beats.length, beats[1].asana.ok, beats[4].asana.ok], [5, false, true]);
    check('and logs the change, not each minute', said.map(m => m.replace(/^.*?(asana .*)$/, '$1')), ['asana failed: no net', 'asana works again']);
  }

  // ---------- GitHub's watch: its own script, with curl stood in for ----------
  {
    const yml = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'watch.yml'), 'utf8').replace(/\r\n/g, '\n');
    const body = yml.slice(yml.indexOf('        run: |\n') + 15, yml.indexOf('      - uses: actions/cache/save')).split('\n').map(l => l.slice(10)).join('\n');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-watch-'));
    const step = answer => {
      fs.writeFileSync(path.join(dir, 'out'), '');
      const r = spawnSync('bash', ['-c', 'sleep() { :; }\ncurl() { ' + answer + '; }\n' + body], { cwd: dir, encoding: 'utf8', env: Object.assign({}, process.env, { GITHUB_OUTPUT: 'out' }) });
      return [r.status, /tell=/.test(fs.readFileSync(path.join(dir, 'out'), 'utf8'))];
    };
    const OK = 'echo \'"ok"\'', QUIET = 'echo \'"quiet"\'';
    check('ok, then quiet: told once, quiet again: not told, ok, quiet: told again', [OK, QUIET, QUIET, QUIET, OK, QUIET].map(a => step(a)[1]), [false, true, false, false, false, true]);
    const MAIL = 'echo \'"mail"\''; step(OK); check('emails stuck: told once, and a real stop after it is told too', [MAIL, MAIL, QUIET, QUIET, OK, MAIL].map(a => step(a)[1]), [true, false, true, false, false, true]);
    const NONE = 'return 7', PAGE = 'echo "<html>no</html>"';
    step(OK); check('no answer, or an error page, for one hour: not told; two hours running: told once', [NONE, OK, PAGE, NONE, NONE, OK].map(a => step(a)), [[0, false], [0, false], [0, false], [0, true], [0, false], [0, false]]);
    check('no answer, then quiet: told; quiet, then no answer: not told again', [NONE, QUIET, NONE, QUIET, OK].map(a => step(a)[1]), [false, true, false, false, false]);
    const pub = require('fs').readFileSync(path.join(__dirname, '..', 'assets', 'js', 'supabase-config.js'), 'utf8');
    check('it uses the site\'s own public address and key, and no secret', [pub.includes(yml.match(/https:\/\/[a-z]+\.supabase\.co/)[0]), pub.includes(yml.match(/sb_publishable_[\w-]+/)[0]), /secrets\./.test(yml), /permissions: \{\}/.test(yml)], [true, true, false, true]);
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
    await db.exec(read('undo/' + file.slice(0, 4) + '_undo.sql')); check('undone', await db.query('select public.helper_pulse()').then(() => 'there', () => 'gone'), 'gone');
  }
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
