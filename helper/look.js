/* ============================================================
   ONE LOOK — every 15 seconds the app asks the database one question (helper_look(), migration 0064): is anything waiting?
   Only what is waiting is then worked on. Before, each worker asked its own table, about 40,000 answers a day that were
   nearly all empty, and the wrapping on each one counts towards the plan's monthly traffic.

     const look = createLook({ db, every?, log? })
     look.add(fn)       fn(r) at each look. r: { pieces, folders, devs, writes, named }, each true or false, and marks and asks once their tables are there; or null when the
                        database gave no such answer (0064 not there, or away), and then a worker looks for itself, as before
     look.none(key)     true only when the last look is fresh and said there is none of it
     look.start(), look.stop()
     startLook(cfg)     the real one, or null without the app's account
   ============================================================ */
'use strict';

const EVERY_MS = 15 * 1000, WAIT_MS = 10 * 1000;   // an answer that takes longer is none, so one hung question never holds up the workers
const KEYS = ['pieces', 'folders', 'devs', 'writes', 'named'];

function createLook(o) {
  const every = o.every || EVERY_MS, log = o.log || (() => {}), clock = o.clock || Date.now;
  const workers = [];
  let last = null, at = 0, busy = false, timer = null, told = false;

  async function look() {
    if (busy) return;
    busy = true;
    try {
      let r = null;
      const asked = clock();
      let late;
      try { r = await Promise.race([o.db.rpc('helper_look'), new Promise(res => { late = setTimeout(() => res(null), o.wait || WAIT_MS); })]); }
      catch (e) { if (e.status === 404 && !told) { told = true; log('The one look is not in the database yet (0064): each worker looks for itself.'); } }
      finally { clearTimeout(late); }
      last = r && KEYS.every(k => typeof r[k] === 'boolean') ? r : null;
      at = asked;
      for (const fn of workers) {
        try { Promise.resolve(fn(last)).catch(e => log('a look failed: ' + e.message)); }
        catch (e) { log('a look failed: ' + e.message); }
      }
    } finally { busy = false; }
  }

  return {
    look,
    add(fn) { workers.push(fn); },
    none(key) { return !!last && last[key] === false && clock() - at < every * 1.5; },
    start() { timer = setInterval(look, every); return timer; },
    stop() { clearInterval(timer); }
  };
}

function startLook(cfg) {
  const db = require('./supabase.js').createClient(cfg);
  if (!db.ready()) return null;
  const l = createLook({ db, log: m => console.log(new Date().toISOString() + ' ' + m) });
  l.start();
  return l;
}

module.exports = { createLook, startLook, EVERY_MS };
