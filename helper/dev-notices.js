/* ============================================================
   DEV NOTICES: about how many notices Asana could send when a development's project is made from its template, and to whom. The page says it
   before the button that starts one (Matt, 2027-01-01: "yes, but with a clear warning secondary button").

   Asana doesn't let a program read a template's tasks. So the newest development made from that same template is counted instead: every task and
   smaller step that came with it (made within half an hour of the project), once for each person following it, and once more for each member of
   the project. Steps a teammate added later aren't counted. It is a ceiling: nobody has proved that Asana tells anyone when a template is copied.

     counted({ db, asana, template }) → { n, who: [[name, n], …] }, most first; null when no development here was made from it. Throws when Asana
                                        or the database can't be read, or past MOST reads
     noticeSayer({ db, asana, file, now, log }) → say(): once a day, and again when start-dev.json names another template, the count of each kind
                                        goes on the sync_state row `start-dev-notices` as { t, house, building }; t is a short mark of the two
                                        templates, never their numbers. A count that can't be made leaves the last one (dev-start.js stops believing it after a week)
   Reads only. Tested by scripts/test-dev-notices.js.
   ============================================================ */
'use strict';

const crypto = require('crypto');
const F = require('../assets/js/dev-start.js');

const DAY_MS = 20 * 3600 * 1000, RETRY_MS = 3600 * 1000, CAME_WITH_MS = 30 * 60 * 1000, MOST = 250, PAGES = 5;

async function counted(o) {
  const { db, asana, template } = o;
  let reads = 0;
  const get = (p, q, more) => { if (++reads > MOST) throw new Error('more than ' + MOST + ' reads'); return asana.get(p, q, more); };
  const devs = (await db.select('dev_projects', {}, 'id,asana_project_gid')).filter(d => /^\d+$/.test(String(d.asana_project_gid || '')));
  let from = null;
  for (const d of devs) {
    let p;
    try { p = (await get('/projects/' + d.asana_project_gid, { limit: null, opt_fields: 'created_at,created_from_template.gid,members.name' }))[0]; }
    catch (e) { if (e.status === 404 || e.status === 403) continue; throw e; }   // a project that is gone is not one to count
    if (!p || String((p.created_from_template || {}).gid) !== String(template) || !Date.parse(p.created_at)) continue;
    if (!from || p.created_at > from.created_at) from = Object.assign({ gid: d.asana_project_gid }, p);
  }
  if (!from) return null;
  const who = new Map(), tell = list => (list || []).forEach(x => { const k = String(x.gid || x.name); const w = who.get(k) || [F.tidy(x.name) || 'Someone', 0]; w[1]++; who.set(k, w); });
  tell(from.members);
  const made = Date.parse(from.created_at), fields = { opt_fields: 'created_at,num_subtasks,followers.name' }, todo = ['/projects/' + from.gid + '/tasks'], seen = new Set();
  while (todo.length) for (const t of await get(todo.shift(), fields, { maxPages: PAGES })) {
    if (!t || seen.has(t.gid) || !(Math.abs(Date.parse(t.created_at) - made) <= CAME_WITH_MS)) continue;
    seen.add(t.gid); tell(t.followers);
    if (t.num_subtasks > 0) todo.push('/tasks/' + t.gid + '/subtasks');
  }
  if (!seen.size) return null;
  const list = Array.from(who.values()).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return { n: list.reduce((s, w) => s + w[1], 0), who: list };
}

function noticeSayer(o) {
  const { db, asana } = o, now = o.now || (() => new Date()), log = o.log || (() => {});
  let next = -Infinity, was = null, busy = false;
  return async () => {
    const sw = o.read(), gids = ['house', 'building'].map(k => (sw.templates[k] || {}).gid || '');
    if (busy || !asana || !sw.on || !gids.some(Boolean)) return false;
    const mark = crypto.createHash('sha256').update(gids.join('|')).digest('hex').slice(0, 12), t = +now();
    if (mark === was && t < next) return false;
    busy = true; was = mark; next = t + RETRY_MS;
    try {
      const old = (await db.select('sync_state', { kind: F.NOTICE_KIND }, 'checked_at,ok,detail', { limit: 1 }))[0];   // the app was started again: a count made today still holds
      let had = null; try { had = JSON.parse(old.detail); } catch (e) { /* none yet */ }
      if (old && old.ok && had && had.t === mark && t - Date.parse(old.checked_at) < DAY_MS) { next = Date.parse(old.checked_at) + DAY_MS; return false; }
      const out = { t: mark, house: null, building: null }, keep = (ok) => db.upsert('sync_state', [{ kind: F.NOTICE_KIND, checked_at: new Date(t).toISOString(), ok, detail: JSON.stringify(out) }], 'kind', { quiet: true });
      if (old && !(had && had.t === mark)) await keep(false);   // another template: the last one's numbers go before the new count, which may fail
      for (const [i, k] of ['house', 'building'].entries()) if (gids[i]) out[k] = await counted({ db, asana, template: gids[i] });
      await keep(true);
      next = t + DAY_MS;
      log('start a development: notices counted, ' + ['house', 'building'].map(k => k + ' ' + (out[k] ? out[k].n : 'not known')).join(', '));
      return true;
    } catch (e) { log('start a development: the notices could not be counted: ' + e.message); return false; }
    finally { busy = false; }
  };
}

module.exports = { counted, noticeSayer, MOST, DAY_MS, RETRY_MS };
