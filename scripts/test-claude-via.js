/* node scripts/test-claude-via.js: the switch that sends the helper's questions through the PC's Claude Code
   (helper/claude-via.js), its lower daily limit, and the calendar job resting while it is on. No real call is made. */
const fs = require('fs'), os = require('os'), path = require('path');
const { EventEmitter } = require('events');
const Via = require('../helper/claude-via.js');
const { createUsage } = require('../helper/usage.js');
let pass = 0, fail = 0;
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log(name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); } };
const home = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-via-'));
const put = (h, o) => fs.writeFileSync(path.join(h, Via.FILE), typeof o === 'string' ? o : JSON.stringify(o));
const at = (y, m, d, hh) => new Date(y, m - 1, d, hh || 9).getTime();

/* a stand-in for the claude program: records what it was started with and answers `out` */
function fakeSpawn(out, seen, opts) {
  return (exe, args, o) => {
    const c = new EventEmitter();
    c.stdout = new EventEmitter(); c.stderr = new EventEmitter();
    let typed = '';
    c.stdin = { on: () => {}, end: s => { typed = s; seen.push({ exe, args, typed, env: o.env, cwd: o.cwd }); if (!(opts && opts.hang)) setImmediate(() => { c.stdout.emit('data', typeof out === 'string' ? out : JSON.stringify(out)); c.emit('close', 0); }); } };
    c.kill = () => { seen.killed = true; };
    return c;
  };
}
const SCHEMA = { type: 'object', properties: { folder: { type: 'string' } }, required: ['folder'], additionalProperties: false };
const fails = p => p.then(() => null, e => ({ message: e.message, status: e.status || null }));

(async () => {
  {
    const h = home();
    check('no file: off', Via.readVia(h, at(2026, 12, 14)), { cli: false, until: null, claudeADay: null });
    put(h, { via: 'cli', until: '2026-12-31', claudeADay: 150 });
    check('on before the day', Via.readVia(h, at(2026, 12, 14)), { cli: true, until: '2026-12-31', claudeADay: 150 });
    check('on through the 30th', Via.readVia(h, at(2026, 12, 30, 23)).cli, true);
    check('off on the 31st, by itself', Via.readVia(h, at(2026, 12, 31, 0)), { cli: false, until: null, claudeADay: null });
    put(h, { via: 'cli' });
    check('no until: on until the file goes; 150 unless it says', Via.readVia(h, at(2027, 6, 1)), { cli: true, until: null, claudeADay: 150 });
    put(h, { via: 'cli', claudeADay: -5, until: 'soon' });
    check('a bad limit or date is not trusted', Via.readVia(h, at(2026, 12, 14)), { cli: true, until: null, claudeADay: 150 });
    put(h, { via: 'api', claudeADay: 150 });
    check('any other way: off', Via.readVia(h, at(2026, 12, 14)).cli, false);
    put(h, '{ not json');
    check('a broken file: off', Via.readVia(h, at(2026, 12, 14)).cli, false);
  }
  {
    const seen = [];
    process.env.CLAUDE_TEST_LEAK = 'x'; process.env.ANTHROPIC_TEST_LEAK = 'y';
    const ask = Via.cliAsk({ home: 'H', exe: 'claude.exe', spawn: fakeSpawn({ type: 'result', subtype: 'success', is_error: false, result: '{"folder":"A"}', structured_output: { folder: 'A' } }, seen) });
    check('the structured answer comes back', await ask('Which folder?', SCHEMA), { folder: 'A' });
    const s = seen[0], arg = k => s.args[s.args.indexOf(k) + 1];
    check('the question is typed in, never an argument', [s.typed, s.args.indexOf('Which folder?')], ['Which folder?', -1]);
    await ask('12 Main St @~/notes.txt, @"C:/a b/c.txt" and \uff20x', SCHEMA);
    check('an at sign in the question never reaches Claude Code as one (it would read what follows as a file to attach)', seen.pop().typed, '12 Main St  at ~/notes.txt,  at "C:/a b/c.txt" and  at x');
    for (const q of ['/clear', '  /model opus', '\n\t/cost', '\ufeff/compact', '!dir', '#remember this', '/a @b', '\u200b/clear', '\u2060 !dir', '\uff0fclear', '\uff03x']) {
      await ask(q, SCHEMA);
      const typed = seen.pop().typed;
      check('never read as a command: ' + JSON.stringify(q), [/^[/!#]/.test(typed.trim()), typed], [false, 'Question: ' + q.replace('@', ' at ')]);
    }
    await ask('12 Main St, unit 4/5', SCHEMA);
    check('any other question is typed as it stands', seen.pop().typed, '12 Main St, unit 4/5');
    check('one print run, the small model, the schema, no tools, no settings, nothing saved',
      [s.args[0], arg('--model'), arg('--json-schema'), arg('--tools'), arg('--setting-sources'), s.args.includes('--strict-mcp-config'), s.args.includes('--no-session-persistence'), arg('--output-format')],
      ['-p', 'haiku', JSON.stringify(SCHEMA), '', '', true, true, 'json']);
    check('a Claude session\'s own settings are not passed on', [s.env.CLAUDE_TEST_LEAK, s.env.ANTHROPIC_TEST_LEAK, typeof s.env.PATH === 'string' || typeof s.env.Path === 'string'], [undefined, undefined, true]);
    check('it runs from the temp folder, never the helper\'s home', s.cwd, os.tmpdir());
    delete process.env.CLAUDE_TEST_LEAK; delete process.env.ANTHROPIC_TEST_LEAK;

    const only = Via.cliAsk({ spawn: fakeSpawn({ type: 'result', subtype: 'success', is_error: false, result: '{"folder":"B"}' }, []) });
    check('no structured field: the text is read', await only('q', SCHEMA), { folder: 'B' });
    const limit = Via.cliAsk({ spawn: fakeSpawn({ type: 'result', subtype: 'success', is_error: true, api_error_status: 429, result: 'Claude usage limit reached. Your limit will reset at 3pm.' }, []) });
    check('the subscription\'s limit stops the day (a 402, not a passing 429)', await fails(limit('q', SCHEMA)), { message: 'Claude usage limit reached. Your limit will reset at 3pm.', status: 402 });
    const down = Via.cliAsk({ spawn: fakeSpawn({ type: 'result', subtype: 'error_during_execution', is_error: true, api_error_status: 529, result: 'Overloaded' }, []) });
    check('a passing error keeps its status', await fails(down('q', SCHEMA)), { message: 'Overloaded', status: 529 });
    const out = Via.cliAsk({ spawn: fakeSpawn('Not logged in. Run /login', []) });
    check('not signed in: a 401', (await fails(out('q', SCHEMA))).status, 401);
    const out2 = Via.cliAsk({ spawn: fakeSpawn({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login' }, []) });
    check('not signed in, said as a result: a 401', (await fails(out2('q', SCHEMA))).status, 401);
    const out3 = Via.cliAsk({ spawn: fakeSpawn({ type: 'result', subtype: 'success', is_error: true, api_error_status: 401, result: 'Failed to authenticate: this login reached its time limit' }, []) });
    check('a sign-in that ran out: a 401 in our own words, which the pages know', await fails(out3('q', SCHEMA)), { message: 'Claude Code on this PC is not signed in', status: 401 });
    const crash = Via.cliAsk({ spawn: fakeSpawn('', []) });
    check('nothing printed (a crash): this question fails, the day is not stopped', await fails(crash('q', SCHEMA)), { message: 'Claude Code gave no answer (it ended with code 0)', status: null });
    const retries = Via.cliAsk({ spawn: fakeSpawn({ type: 'result', subtype: 'error_max_structured_output_retries', is_error: true }, []) });
    check('an answer that can\'t be used is marked so, and the job moves past it', [(await retries('q', SCHEMA).catch(e => e)).unusable, (await Via.cliAsk({ spawn: fakeSpawn({ type: 'result', subtype: 'success', is_error: false, result: 'no' }, []) })('q', SCHEMA).catch(e => e)).unusable], [true, true]);
    check('a one-off failure with no status from Claude: no status', await fails(retries('q', SCHEMA)), { message: 'error_max_structured_output_retries', status: null });
    const ctx = Via.cliAsk({ spawn: fakeSpawn({ type: 'result', subtype: 'success', is_error: true, result: 'Prompt is over the context limit' }, []) });
    check('the word limit alone does not stop the day', (await fails(ctx('q', SCHEMA))).status, null);
    {
      const hh = home(), uu = createUsage(hh, { now: () => at(2026, 12, 14) });
      const gg = uu.guard(retries, 'folders');
      const e1 = await gg('1').then(() => null, e => e), e2 = await gg('2').then(() => null, e => e);
      check('so the guard lets the next question through', [!!e1.stopAsking, !!e2.stopAsking, uu.status().blocked, uu.status().claude], [false, false, null, 2]);
    }
    const junk = Via.cliAsk({ spawn: fakeSpawn({ type: 'result', subtype: 'success', is_error: false, result: 'I think folder A' }, []) });
    check('an answer that is not the JSON asked for', await fails(junk('q', SCHEMA)), { message: 'the model\'s answer could not be read', status: null });
    const slowSeen = [];
    const slow = Via.cliAsk({ timeoutMs: 30, spawn: fakeSpawn('', slowSeen, { hang: true }) });
    check('no answer in time: stopped, and no status (it passes)', [await fails(slow('q', SCHEMA)), slowSeen.killed], [{ message: 'Claude didn\'t answer in time', status: null }, true]);
    const gone = Via.cliAsk({ exe: path.join(os.tmpdir(), 'no-such-claude.exe') });
    check('not installed: a 404, nothing started', (await fails(gone('q', SCHEMA))).status, 404);
  }
  {
    const h = home(); let now = at(2026, 12, 14);
    const seen = [], api = [];
    const apiAsk = async p => { api.push(p); return { folder: 'api' }; };
    const o = { now: () => now, spawn: fakeSpawn({ type: 'result', subtype: 'success', is_error: false, structured_output: { folder: 'cli' } }, seen) };
    check('no key, no switch: no ask at all', Via.route({ home: h }, null, o), null);
    const ask = Via.route({ home: h }, apiAsk, o);
    check('switch off: the API key', [await ask('a', SCHEMA), api.length, seen.length], [{ folder: 'api' }, 1, 0]);
    put(h, { via: 'cli', until: '2026-12-31', claudeADay: 150 });
    check('switch on, no restart: the PC\'s Claude Code', [await ask('b', SCHEMA), api.length, seen.length], [{ folder: 'cli' }, 1, 1]);
    now = at(2026, 12, 31);
    check('on the day: back to the API key by itself', [await ask('c', SCHEMA), api.length, seen.length], [{ folder: 'api' }, 2, 1]);
    now = at(2026, 12, 14);
    const noKey = Via.route({ home: h }, null, o);
    check('switch on with no key: still asks', await noKey('d', SCHEMA), { folder: 'cli' });
    now = at(2026, 12, 31);
    check('and once it ends with no key: a plain refusal', await fails(noKey('e', SCHEMA)), { message: 'No Anthropic key in the helper config', status: 401 });

    const AI = require('../helper/folder-ai.js');
    put(h, { via: 'cli', claudeADay: 150 });   // no last day: makeAsk reads the real clock
    check('folder guesses: they have the backup for a day without credit', [typeof AI.makeAsk({ home: h, anthropicKey: 'x' }).backup, Via.withBackup(null)], ['function', null]);
    check('folder guesses: an ask with the switch alone, none with neither', [typeof AI.makeAsk({ home: h }), (fs.unlinkSync(path.join(h, Via.FILE)), AI.makeAsk({ home: h }))], ['function', null]);
  }
  {
    /* the daily limit follows the switch, and a "no" through the PC stops the day */
    const h = home(), now = at(2026, 12, 14);
    put(h, { via: 'cli', until: '2026-12-31', claudeADay: 2 });
    const stops = [];
    const u = createUsage(h, { now: () => now, claudeADay: () => Via.readVia(h, now).claudeADay, onStop: w => stops.push(w) });
    const g = u.guard(async () => ({ ok: 1 }), 'folders');
    await g('1'); await g('2');
    check('the switch\'s limit is the limit', [(await fails(g('3'))).message, u.status().limit], ['today\'s limit of 2 questions to Claude is used; the rest wait for tomorrow', 2]);
    fs.unlinkSync(path.join(h, Via.FILE));
    check('without the switch: 300 again', u.status().limit, 300);
    const h2 = home();
    const u2 = createUsage(h2, { now: () => now });
    const g2 = u2.guard(Via.cliAsk({ spawn: fakeSpawn({ type: 'result', subtype: 'success', is_error: true, api_error_status: 429, result: 'Claude usage limit reached' }, []) }), 'folders');
    const e1 = await g2('1').then(() => null, e => e), e2 = await g2('2').then(() => null, e => e);
    check('the subscription\'s limit: one question, then none until tomorrow', [e1.stopAsking, e2.stopAsking, u2.status().claude, /^Claude turned the question down \(402: Claude usage limit reached\)/.test(e1.message)], [true, true, 1, true]);
  }
  {
    /* the calendar job rests while the switch is on */
    const h = home();
    fs.writeFileSync(path.join(h, 'google-calendar.json'), JSON.stringify({ client_id: 'i', client_secret: 's', refresh_token: 'r' }));
    const { calendarJobs } = require('../helper/runner.js');
    let reads = 0;
    const client = new Proxy({}, { get: () => () => { reads++; return Promise.resolve([]); } });
    const jobs = calendarJobs({ home: h, anthropicKey: 'sk-test' }, client, createUsage(h), { fetch: async () => { reads++; throw new Error('no network in a test'); } });
    if (jobs.calendar) {
      put(h, { via: 'cli', until: '2999-01-01' });
      check('resting: nothing read, nothing asked, no error', [await jobs.calendar(), reads], [null, 0]);
      fs.unlinkSync(path.join(h, Via.FILE));
      await jobs.calendar().catch(() => {});
      check('switch off: the job runs again', reads > 0, true);
    } else check('the calendar job exists with a sign-in file', false, true);
  }
  console.log(fail ? fail + ' FAILED, ' + pass + ' passed' : 'claude via: all ' + pass + ' checks passed');
  process.exit(fail ? 1 : 0);
})();
