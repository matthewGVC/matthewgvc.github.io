/* helper/usage.js: the guard on what costs money (Matt, 2026-12-14: "never again").
   On 2026-12-12 the calendar job asked Claude some 25,000 questions in a day and a half and read the database
   table behind it every minute: the Claude account ran out of credit and the database went over its
   monthly traffic allowance. So:

   1. Every paid question to Claude, from any helper job, goes through guard(). Together they stop at
      CLAUDE_A_DAY (300) a day; the rest wait for tomorrow.
   2. An answer of "no" from Claude's side (a 4xx: no credit, a bad key, a refused request; not 408, 409 or
      429, which pass) stops every job's questions until the next day. Nothing asks again in a loop. To lift a
      stop sooner (credit was added), delete usage.json in the helper's home and restart the helper.
      One "no" is different: the paid credit has run out. An ask that has a `backup` (the Claude Code signed in on this PC,
      claude-via.js) goes to it, that question and the rest of the day's, and the day's limit drops to BACKUP_A_DAY (150).
      It is said once; the next day starts on the paid key again. If the backup says no too, everything stops as above.
   3. Once a day the log gets one line: questions asked (by job) and roughly how many database rows were read.

   The count lives in <home>\usage.json ({ day, claude, jobs, rows, blocked, off?, low? }), no titles, no secrets.
   A NEW JOB THAT CALLS A PAID SERVICE MUST ASK THROUGH guard(), and its plan must say what a day costs.

     createUsage(home, { claudeADay, now, onStop, onNote }) → u     claudeADay may be a function (claude-via.js lowers it while its switch is on); onStop(why) is called once when the questions stop for the day, onNote(what) when they only change way
       u.guard(ask, job)     → ask(prompt, schema) that counts, refuses past the limit, and blocks on a 4xx.
                               ask.backup: a second way to ask, used once the paid credit is out
                               A refusal is an Error with stopAsking = true (and a plain-words message).
       u.guard(ask, job, { alone: 'the second reading' })   the same count and limit, but a 4xx stops only the questions guarded
                               under that name until the next day (the error also carries alone = true): for a second model the
                               key may not be allowed. A 4xx that is about the whole account stops the rest at their next question
       u.count(job)          → counts one question asked outside guard(), in the same day's total
       u.tick(rowsRead, log) → called each minute by the runner: adds the rows read since last time, and on a
                               new day logs yesterday's line and starts the count again
       u.status()            → { day, claude, limit, jobs, rows, blocked } for /health */
const fs = require('fs');
const path = require('path');

const CLAUDE_A_DAY = 300, BACKUP_A_DAY = 150;
const FILE = 'usage.json';

const dayOf = ms => { const d = new Date(ms), p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };

/* Claude's own sentence out of its error (the SDK's message is the status and the raw JSON), cut short */
function sayOf(e) {
  const raw = String((e && e.message) || ''), m = /"message"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(raw);
  return (m ? m[1].replace(/\\(.)/g, '$1') : raw.replace(/^\d{3}\s+/, '')).replace(/\s+/g, ' ').replace(/[.\s]+$/, '').slice(0, 120);
}

function createUsage(home, o) {
  o = o || {};
  const file = path.join(home, FILE), now = o.now || Date.now, full = () => (typeof o.claudeADay === 'function' ? o.claudeADay() : o.claudeADay) || CLAUDE_A_DAY, limitNow = () => (s.low ? Math.min(full(), BACKUP_A_DAY) : full());
  const fresh = () => ({ day: dayOf(now()), claude: 0, jobs: {}, rows: 0, blocked: null });
  let s = fresh(), ended = null, lastRows = null;
  const read = () => {
    try {
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (d && typeof d.day === 'string') return { day: d.day, claude: Number(d.claude) || 0, jobs: d.jobs || {}, rows: Number(d.rows) || 0, blocked: d.blocked || null, off: d.off || undefined, low: d.low || undefined };
    } catch (e) { /* none yet */ }
    return null;
  };
  s = read() || s;
  /* another program on this PC may have counted since (scripts/calendar-eval.js, run by hand): the higher count stands */
  const merge = () => {
    const d = read();
    if (!d || d.day !== s.day) return;
    s.claude = Math.max(s.claude, d.claude); s.rows = Math.max(s.rows, d.rows); s.blocked = s.blocked || d.blocked; s.low = s.low || d.low; if (d.off) s.off = Object.assign({}, d.off, s.off);
    Object.keys(d.jobs).forEach(k => { s.jobs[k] = Math.max(s.jobs[k] || 0, Number(d.jobs[k]) || 0); });
  };
  const save = () => { try { const tmp = file + '.' + process.pid + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(s)); fs.renameSync(tmp, file); } catch (e) { /* counted in memory until it can be written */ } };
  const roll = () => { if (s.day !== dayOf(now())) { ended = s; s = fresh(); merge(); save(); } else merge(); };
  const count = job => { roll(); s.claude++; s.jobs[job] = (s.jobs[job] || 0) + 1; save(); };
  const stop = why => Object.assign(new Error(why), { stopAsking: true });
  /* the questions have just been stopped for the day: told once, so Matt's Errors page can show one line */
  const block = why => { s.blocked = why; save(); if (o.onStop) { try { o.onStop(why); } catch (e) { /* the stop stands either way */ } } };
  /* the paid credit is out (not a bad key, a refused model or a limit): said once, and the day goes on through the backup */
  const noCredit = e => /credit balance is too low/i.test(String((e && e.message) || ''));
  const goLow = () => {
    if (s.low) return;
    s.low = 'the paid Claude credit is used up, so questions go through this PC\'s Claude Code until tomorrow, ' + BACKUP_A_DAY + ' a day at most'; save();
    if (s.claude <= BACKUP_A_DAY && o.onNote) { try { o.onNote(s.low); } catch (e) { /* it goes on either way */ } }
  };
  const lineOf = d => 'usage on ' + d.day + ': ' + d.claude + ' questions to Claude of ' + (d.low ? Math.min(full(), BACKUP_A_DAY) : full()) + ' allowed' +
    (Object.keys(d.jobs).length ? ' (' + Object.keys(d.jobs).sort().map(k => k + ' ' + d.jobs[k]).join(', ') + ')' : '') +
    ', about ' + d.rows + ' database rows read' + (d.low ? '; ' + d.low : '') + (d.blocked ? '; questions were stopped: ' + d.blocked : '') + Object.keys(d.off || {}).map(k => '; ' + d.off[k]).join('');

  function guard(ask, job, g) {
    if (!ask) return ask;
    const alone = g && g.alone, off = () => alone && s.off && s.off[alone], stopAlone = () => Object.assign(stop(off()), { alone: true });
    const guarded = async (prompt, schema, again) => {   // again: the same question on the backup; the refused one cost nothing, so it counts once
      roll();
      if (s.blocked) throw stop(s.blocked);
      if (off()) throw stopAlone();
      const limit = limitNow();
      if (s.claude >= limit + (again ? 1 : 0)) {
        block('today\'s limit of ' + limit + ' questions to Claude is used; the rest wait for tomorrow');
        throw stop(s.blocked);
      }
      if (!again) count(job);
      const backup = ask.backup, used = !!(s.low && backup);
      try { return await (used ? backup : ask)(prompt, schema); }
      catch (e) {
        if (!used && backup && noCredit(e)) { goLow(); return guarded(prompt, schema, true); }   // once: from here the backup is used
        const status = e && Number(e.status);
        /* 408, 409 and 429 are passing trouble (a timeout, a clash, too fast): they end that run's questions only */
        if (status >= 400 && status < 500 && [408, 409, 429].indexOf(status) === -1) {
          if (alone) {
            if (!off()) {
              const why = 'Claude turned ' + alone + ' down (' + status + ': ' + sayOf(e) + '); only that waits until tomorrow';
              s.off = Object.assign({}, s.off, { [alone]: why }); save();
              if (o.onStop) { try { o.onStop(why); } catch (x) { /* the stop stands either way */ } }
            }
            throw stopAlone();
          }
          if (s.blocked) throw stop(s.blocked);   // another question in flight already stopped the day: told once
          block('Claude turned the question down (' + status + ': ' + sayOf(e) + '); nothing asks again until tomorrow');
          throw stop(s.blocked);
        }
        throw e;
      }
    };
    return (prompt, schema) => guarded(prompt, schema);
  }

  function tick(rowsRead, log) {
    roll();
    if (ended) { if (log) log(lineOf(ended)); ended = null; }
    if (Number.isFinite(rowsRead)) {
      const more = lastRows == null ? rowsRead : rowsRead - lastRows;
      lastRows = rowsRead;
      if (more > 0) { s.rows += more; save(); }
    }
  }

  return { guard, count, tick, status: () => { roll(); return { day: s.day, claude: s.claude, limit: limitNow(), jobs: Object.assign({}, s.jobs), rows: s.rows, blocked: s.blocked }; }, line: () => lineOf(s) };
}

module.exports = { createUsage, CLAUDE_A_DAY, BACKUP_A_DAY, FILE };
