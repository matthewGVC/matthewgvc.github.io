/* ============================================================
   Run a list of real tasks, each by a tester who knows nothing of how the workspace is built (stage 11c).

     node scripts/audit-tester.js serve ...                     (first, in its own window)
     node scripts/audit-run.js --tasks <tasks.json> --out <folder> [--only 1,24,37] [--at-once 5] [--model claude-sonnet-5-6]

   tasks.json: [{ n, who, size, persona, task, first }]. Each tester is its own Claude run, started with --safe-mode in an empty
   folder, so it is not handed this project's notes; the one command it can run is the copy's, beside reading files. Its
   report and what it cost go to <out>/<run>/report.json. A task that already has a report is not run again. Nobody starts
   between 01:00 and 03:30 on this PC's clock (the nightly jobs).
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const { ask } = require('./audit-tester.js');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i === -1 ? d : process.argv[i + 1]; };
const out = path.resolve(arg('out')), model = arg('model', 'claude-sonnet-5-6'), many = +arg('at-once', 5), only = arg('only', '').split(',').filter(Boolean).map(Number);
const tasks = JSON.parse(fs.readFileSync(arg('tasks'), 'utf8')).filter(t => !only.length || only.includes(t.n));

const prompt = t => `You are playing ${t.persona} You work on a real estate team, you are busy, and you are not a computer person. Your team has a new internal website, and this is one of your first times using it.

What you need right now: "${t.task}"

You use the website through a browser on your ${t.size === 'phone' ? 'phone' : 'office computer'}. It is already open in front of you and you are signed in. Work it with these commands, run in this folder with Bash:
  node w.js look                 see the screen again
  node w.js tap "words"          tap what says that on the screen (or: node w.js tap 200 340, a position on the picture)
  node w.js type "text"          type where the cursor is
  node w.js key Enter            press a key
  node w.js scroll down          or up
  node w.js back                 go back a page
After each one you are told the name of a picture of the screen, such as 02.png, in this folder. Open it with the Read tool and look at it, as you would look at your screen. Start with: node w.js look

How to do it:
- Do what this person would do, and only what they can see. Don't guess web addresses, don't open any other file, and don't work out how the site is made.
- If something is not there, say so. "I couldn't find it" is a good answer; a guess is not. If the site says you can't have it or it isn't known, that is an answer too: say what it told you.
- If the task asks you to change or start something, really do it: it is a practice copy, so nothing real happens. Things that wait for another computer to finish will stay waiting; that is fine.
- Stop when a real person would: when you have it, or when you would give up and phone a colleague. Most things should take under 15 steps; never go past 40.

When you finish, reply with only this JSON:
{"done": "yes" | "partly" | "no",
 "answer": "what you would now tell the person who asked, with the facts you found",
 "where": "where on the site you found it",
 "wrong_turns": ["each place you looked first that didn't help"],
 "hesitations": ["each moment you weren't sure what to tap or what something meant, and why"],
 "words": ["each word or label you didn't understand"],
 "too_much": ["anything on the way that was clutter, repeated or in the way for this task"],
 "missing": ["any fact you needed that was blank or not there"],
 "ease": 1 to 5 (5 = immediate),
 "said": "one honest sentence this person would say about it"}`;

function quiet() { const d = new Date(), m = d.getHours() * 60 + d.getMinutes(); return m >= 50 && m < 210; }   // from 00:50, so nobody is still walking at 01:00
function claude(t, dir) {
  return new Promise(ok => {
    const env = Object.assign({}, process.env); for (const k of Object.keys(env)) if (/^CLAUDE/.test(k)) delete env[k];
    const c = spawn('claude', ['-p', '--safe-mode', '--model', model, '--output-format', 'json', '--tools', 'Bash,Read', '--allowedTools', '"Bash(node w.js:*)"', 'Read'], { cwd: dir, env, shell: true });
    let o = '', e = ''; c.stdout.on('data', d => o += d); c.stderr.on('data', d => e += d);
    const stop = setTimeout(() => c.kill(), 25 * 60000);
    c.on('close', code => { clearTimeout(stop); let j = null; try { j = JSON.parse(o); } catch (x) { /* below */ } ok({ code, j, e: e.slice(0, 500), o: j ? '' : o.slice(0, 500) }); });
    c.stdin.end(prompt(t));
  });
}
(async () => {
  const queue = tasks.slice(); let stop = false;
  await Promise.all(Array.from({ length: Math.min(many, queue.length) }, async () => {
    while (queue.length && !stop) {
      if (quiet()) { await new Promise(r => setTimeout(r, 60000)); continue; }
      const t = queue.shift(), run = 't' + String(t.n).padStart(2, '0') + (arg('again', '') ? '-' + arg('again') : ''), rep = path.join(out, run, 'report.json');
      if (fs.existsSync(rep)) continue;
      const dir = await ask('/new', { run, who: t.who, size: t.size, first: t.first, at: t.at });
      const a = await claude(t, dir); await ask('/end', { run }).catch(() => {});
      const u = (a.j && a.j.usage) || {}, tokens = { fresh: u.input_tokens || 0, kept: u.cache_creation_input_tokens || 0, reread: u.cache_read_input_tokens || 0, wrote: u.output_tokens || 0 };
      const text = (a.j && a.j.result) || '', m = /\{[\s\S]*\}/.exec(text); let said = null; try { said = JSON.parse(m[0]); } catch (x) { said = null; }
      if (!a.j || a.j.is_error) { console.log(run + ' FAILED: ' + (text || a.e || a.o).slice(0, 300)); if (/limit|credit|quota/i.test(text + a.e)) { stop = true; console.log('stopping: the account\'s limit'); } continue; }
      fs.writeFileSync(rep, JSON.stringify({ task: t, said, text: said ? undefined : text, turns: a.j.num_turns, cost: a.j.total_cost_usd, tokens, models: Object.keys(a.j.modelUsage || {}), ms: a.j.duration_ms }, null, 1));
      const steps = JSON.parse(fs.readFileSync(path.join(out, run, 'log.json'), 'utf8')).steps.length;
      console.log(run + ' ' + t.who + ' ' + (said ? said.done + ' ease ' + said.ease : 'no report') + ' · ' + steps + ' steps · tokens ' + Object.values(tokens).reduce((x, y) => x + y, 0) + ' (reread ' + tokens.reread + ')');
    }
  }));
  console.log('finished');
})();
