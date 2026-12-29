/* helper/claude-via.js: where the helper's questions to Claude go.

   Normally they go to Claude's API with the key in the helper's config, which is paid for by the question.
   When that credit is out, Matt can send them through the Claude Code already signed in on this PC instead
   (his GVC subscription), for a while (Matt, 2026-12-14: "Set the cap to 150 and swap / Ignore calendar stuff
   until the 31st"). The switch is one small file in the helper's home, claude-via.json:

     { "via": "cli", "until": "2026-12-31", "claudeADay": 150 }

   While it is on (via is "cli" and today is before `until`; no `until` means until the file is removed):
     - the folder guesses (folder-ai.js) ask through `claude -p` instead of the API key;
     - the daily limit in usage.js is claudeADay (150) instead of 300;
     - the calendar job does not run at all (its backlog would eat the subscription's allowance).
   On the `until` day everything goes back by itself: no restart, nothing to remember. The file is read each
   time it matters, so adding or removing it needs no restart either.

   Every question still goes through usage.js's guard. A "no" from Claude Code (not signed in, or the
   subscription's own limit reached) comes back as a 4xx, so the guard stops the day's questions: no loops.

   The same Claude Code is the backup for a day on which the paid credit turns out to be used up (withBackup; usage.js
   decides when, and keeps the count). That needs no file, and the calendar job doesn't rest for it.

     withBackup(ask, { model? })  → the same ask with .backup = cliAsk; null stays null
     readVia(home, nowMs?)      → { cli, until, claudeADay }   cli false when the file is absent, off or past
     cliAsk({ model?, timeoutMs?, exe?, spawn? }) → ask(prompt, schema) → the model's JSON
     route(cfg, apiAsk, o?)     → ask that picks by the switch at each call; null when neither way is set up */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

const FILE = 'claude-via.json';
const CLI_A_DAY = 150;
const TIMEOUT_MS = 45000;
const SYSTEM = 'Answer the question you are given. Reply only through the structured output.';

const dayOf = ms => { const d = new Date(ms), p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };

function readVia(home, nowMs) {
  const off = { cli: false, until: null, claudeADay: null };
  let d;
  try { d = JSON.parse(fs.readFileSync(path.join(home, FILE), 'utf8')); } catch (e) { return off; }
  if (!d || d.via !== 'cli') return off;
  const until = typeof d.until === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.until) ? d.until : null;
  if (until && dayOf(nowMs == null ? Date.now() : nowMs) >= until) return off;
  const n = Number(d.claudeADay);
  return { cli: true, until, claudeADay: Number.isInteger(n) && n > 0 ? n : CLI_A_DAY };
}

/* the program behind the `claude` command (npm's global folder); the command itself is a .cmd, which can't
   take a JSON argument safely */
const defaultExe = () => path.join(process.env.APPDATA || '', 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');

/* Claude Code reads "@something" in a question as a file to attach, whatever its tools are set to. A question here is only
   ever words (addresses, folder names), so an at sign is spelled out and nothing on this PC can be named by one. */
const plainText = prompt => String(prompt).replace(/[@\uff20\ufe6b]/g, ' at ');

/* Claude Code takes a question that starts with "/" (or "!" or "#") as a command to itself, not as words to answer: such a
   one is typed after a plain word. Every other question is typed as it stands. */
const asWords = prompt => { const t = plainText(prompt); return /^[\s\p{Cf}]*[/!#\uFF0F\uFF01\uFF03]/u.test(t) ? 'Question: ' + t : t; };

/* an answer that can't be used, and asking again would give the same: marked as classify.js marks its own */
const noUse = message => Object.assign(new Error(message), { unusable: true });
const failed = (message, status) => Object.assign(new Error(message), status ? { status } : {});

function cliAsk(o) {
  o = o || {};
  const spawn = o.spawn || require('child_process').spawn;
  const timeoutMs = o.timeoutMs || TIMEOUT_MS;
  return function ask(prompt, schema) {
    return new Promise((resolve, reject) => {
      const exe = o.exe || defaultExe();
      if (!o.spawn && !fs.existsSync(exe)) return reject(failed('Claude Code isn\'t installed on this PC (' + exe + ')', 404));
      /* no tools, no settings, no connectors, nothing saved: one question, one answer */
      const args = ['-p', '--model', o.model || 'haiku', '--output-format', 'json', '--json-schema', JSON.stringify(schema),
        '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence', '--system-prompt', SYSTEM];
      /* a hand run from inside a Claude session must not pass that session's own settings on */
      const env = {};
      Object.keys(process.env).forEach(k => { if (!/^(CLAUDE|ANTHROPIC)/i.test(k)) env[k] = process.env[k]; });
      let child, out = '', done = false;
      const end = (err, val) => { if (done) return; done = true; clearTimeout(timer); if (err) reject(err); else resolve(val); };
      const timer = setTimeout(() => { try { child && child.kill(); } catch (e) { /* gone already */ } end(failed('Claude didn\'t answer in time')); }, timeoutMs);
      /* run from the temp folder, never the helper's home (its files are not Claude Code's to look at) */
      try { child = spawn(exe, args, { cwd: os.tmpdir(), env, windowsHide: true }); }
      catch (e) { return end(failed('Claude Code could not be started: ' + e.message, 404)); }
      if (child.stdout.setEncoding) child.stdout.setEncoding('utf8');
      child.stdout.on('data', d => { out += d; });
      child.stderr.on('data', () => {});
      child.on('error', e => end(failed('Claude Code could not be started: ' + e.message, 404)));
      child.on('close', code => {
        /* only a clear "no" gets a 4xx, which stops the day's questions (usage.js): not signed in, the subscription's
           own limit (it does not pass in a minute), or a 4xx Claude itself gave. Anything else fails this one question. */
        const signedOut = t => /not logged in|log ?in|invalid api key|unauthori[sz]ed/i.test(t);
        let j;
        try { j = JSON.parse(out); }
        catch (e) {
          return end(signedOut(out) ? failed('Claude Code on this PC is not signed in', 401)
            : failed('Claude Code gave no answer (it ended with code ' + code + ')'));
        }
        if (j.is_error || j.subtype !== 'success') {
          const said = String(j.result || j.subtype || 'no answer').replace(/\s+/g, ' ').slice(0, 120);
          const s = Number(j.api_error_status) || 0;
          if (s === 429 || /usage limit|limit reached|rate limit/i.test(said)) return end(failed(said, 402));
          if (s === 401) return end(failed('Claude Code on this PC is not signed in', 401));
          if (s >= 400 && s < 500 && s !== 408 && s !== 409) return end(failed(said, s));
          if (!s && signedOut(said)) return end(failed('Claude Code on this PC is not signed in', 401));
          if (j.subtype === 'error_max_structured_output_retries') return end(noUse(said));
          return end(failed(said, s >= 500 ? s : undefined));
        }
        if (j.structured_output && typeof j.structured_output === 'object') return end(null, j.structured_output);
        try { end(null, JSON.parse(j.result)); } catch (e) { end(noUse('the model\'s answer could not be read')); }
      });
      child.stdin.on('error', () => {});
      child.stdin.end(asWords(prompt));
    });
  };
}

function route(cfg, apiAsk, o) {
  o = o || {};
  const home = cfg && cfg.home;
  if (!apiAsk && !(home && readVia(home, o.now && o.now()).cli)) return null;
  let cli = null;
  return function ask(prompt, schema) {
    if (home && readVia(home, o.now && o.now()).cli) {
      cli = cli || cliAsk(Object.assign({ home }, o));
      return cli(prompt, schema);
    }
    if (!apiAsk) return Promise.reject(failed('No Anthropic key in the helper config', 401));
    return apiAsk(prompt, schema);
  };
}

/* what usage.js's guard goes to when the paid credit is out */
const withBackup = (ask, o) => ask && Object.assign(ask, { backup: cliAsk(o) });

module.exports = { readVia, cliAsk, route, withBackup, FILE, CLI_A_DAY };
