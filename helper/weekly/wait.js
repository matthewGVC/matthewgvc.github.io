/* ============================================================
   A SUNDAY EMAIL THAT HAS TO WAIT: what a read that failed does to this Sunday's email, for Matt's (weekly-report.js) and the
   team's (team.js). The app keeps one note for each, in its home, so a restart while one waits still tells when it never went.

     noteIn(file)     the note as it was left; no file, or one that can't be read: an empty one. A plain {} works too, in memory alone
     const w = waiting(note, name, slot, now)   slot: when this Sunday's email was due. A note from another Sunday starts afresh
       w.resting()      a try failed less than ten minutes ago: nothing is read yet
       w.failed(what)   counts a failed try, says so in the log once, → how many there have been
       w.over()         it went, or it was given up: nothing is waiting
     lapsed(note, now, open)   the app asks each minute: a sentence, once, when an email was still waiting as its time ran out

   Tries are counted, not hours: a computer that slept between two of them hasn't tried for an hour. Ten minutes apart, as each
   reads whole tables.
   ============================================================ */
'use strict';

const EVERY_MS = 10 * 60000;
// the same minute's tick can come a moment early
const SLACK_MS = 5000;

function noteIn(file) {
  const fs = require('fs'); let n = {};
  try { const had = JSON.parse(fs.readFileSync(file, 'utf8')); if (had && Number.isFinite(had.slot) && Number.isFinite(had.tries)) n = had; } catch (e) { /* none yet */ }
  return Object.defineProperty(n, 'keep', { value: () => { try { fs.writeFileSync(file + '.tmp', JSON.stringify(n)); fs.renameSync(file + '.tmp', file); } catch (e) { console.log('The note of a waiting Sunday email could not be saved: ' + e.message); } } });   // not listed, so never saved or cleared
}
const keep = n => { if (n.keep) n.keep(); };

function waiting(note, name, slot, now) {
  const n = note || {}, t = +now;
  if (n.slot !== +slot) { Object.keys(n).forEach(k => delete n[k]); Object.assign(n, { slot: +slot, tries: 0, next: 0 }); }
  return {
    resting: () => t < n.next - SLACK_MS && n.next - t <= EVERY_MS,
    failed: what => {
      if (!n.tries) console.log(new Date(t).toLocaleString() + ' ' + name + ' waits: ' + what + ' could not be read');
      n.tries++; n.next = t + EVERY_MS; n.what = what; keep(n);
      return n.tries;
    },
    over: () => { const had = n.tries; n.tries = 0; n.next = 0; if (had) keep(n); }
  };
}

function lapsed(note, now, open) {
  const slot = note && note.tries ? open(now) : null;
  if (!note || !note.tries || (slot && +slot === note.slot)) return null;   // another Sunday's slot may be open by now
  const what = note.what;
  note.tries = 0; note.next = 0; keep(note);
  return 'It didn\'t go this Sunday: ' + what + ' could not be read before its time ran out';
}

module.exports = { noteIn, waiting, lapsed, EVERY_MS };
