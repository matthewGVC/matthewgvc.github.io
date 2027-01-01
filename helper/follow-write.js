/* ============================================================
   FOLLOW A WRITE — once the app has changed a task in Asana it reads that task again itself, so the page says what
   happened within seconds and doesn't wait on Asana's change feed (2026-12-31: the feed said nothing for minutes after a
   pitch was moved, and its page went on saying Pitch).

     const follow = createFollow({ db, sync, runAsana?, sleep?, log?, settleMs? })
       db      helper/supabase.js: reads the listing back
       sync    (gids) => asana-sync.js syncNow({ kind: 'events', gids }): the same read the one-minute check makes
     follow.add(row)     an asana_writes row Asana has taken, or may have (writeWaiting's onSent)
     await follow.run()  reads what was added, all of it in one go. → { read, again }; never throws

   A stage move waits a few seconds first: the stage comes from the task's Listing Status, which Asana's own rule sets about
   a second after the section moves. Read back while the two still disagree, it is read again on the next runs, five times
   at most. A read that fails is tried again on the next runs, five times at most. Anything missed here (a restart) is
   still covered by the feed and the minute's look, and a listing's step by the feed or the 3:00 read.
   ============================================================ */
'use strict';

const SETTLE_MS = 5000;
const TRIES = 5;
const MOST = 20;          // tasks in one read; the rest wait for the next run

function createFollow(o) {
  const sleep = o.sleep || (ms => new Promise(r => setTimeout(r, ms)));
  const log = o.log || (m => console.log(new Date().toISOString() + ' ' + m));
  const waiting = new Map();                          // gid → { stage, tries }
  let failing = false;

  function add(row) {
    const gid = row && row.task_gid ? String(row.task_gid) : '';
    if (!gid || row.dev_project_id) return;           // a development's step isn't in a listings project: the half-hour read has it, as before
    const was = waiting.get(gid);
    waiting.set(gid, { stage: row.field === 'stage' || !!(was && was.stage), tries: 0 });
  }

  // the section and the status name one stage: the move and Asana's own rule are both in
  async function agrees(gid) {
    const rows = await o.db.select('properties', { asana_gid: gid }, 'id,asana', { limit: 5 });
    return (rows || []).every(p => !p.asana || !p.asana.stageFromStatus || !p.asana.stageFromSection || p.asana.stageFromStatus === p.asana.stageFromSection);
  }

  async function run() {
    const out = { read: 0, again: 0 };
    const now = Array.from(waiting.keys()).slice(0, MOST);
    if (!now.length) return out;
    try {
      if (now.some(g => waiting.get(g).stage && !waiting.get(g).tries)) await sleep(o.settleMs === undefined ? SETTLE_MS : o.settleMs);
      const gids = {};
      now.forEach(g => { gids[g] = true; });
      const got = await require('./asana-write.js').syncOneTask({ sync: () => o.sync(gids), runAsana: o.runAsana });
      if (got.threw) throw got.threw;
      if (got.slow) throw new Error('the read took too long');
      if (got.res && (got.res.ok === false || (got.res.report && got.res.report.ok === false))) throw new Error((got.res.report && got.res.report.aborted) || 'the read did not finish');
      // one task Asana wouldn't give is only a warning to the run: here it is the read that failed
      const unread = ((got.res && got.res.report && got.res.report.warnings) || []).filter(x => /could not be read/.test(String(x)))[0];
      if (unread) throw new Error(unread);
      for (const g of now) {
        const w = waiting.get(g);
        w.tries++;
        out.read++;
        if (w.stage && w.tries < TRIES && !(await agrees(g))) { out.again++; continue; }
        waiting.delete(g);
      }
      failing = false;
    } catch (e) {
      // tried again on the next run, and let go after five
      now.forEach(g => { const w = waiting.get(g); if (w && ++w.tries >= TRIES) waiting.delete(g); else if (w) out.again++; });
      if (!failing) log('A changed task could not be read back yet: ' + String((e && e.message) || e).replace(/\s+/g, ' ').slice(0, 200));
      failing = true;
    }
    return out;
  }

  return { add, run, size: () => waiting.size };
}

module.exports = { createFollow, SETTLE_MS, TRIES, MOST };
