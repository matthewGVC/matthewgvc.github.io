/* helper/site/job.js: the team website's listings, brought up to date once a day (Matt, 2026-12-28).

     run({ client, home, now, open, look, ok, stop })   the daily job (runner.js, schedule.js `site`)
     node helper/site/job.js look                 reads the site and says what would change and what is waiting in Framer. Writes nothing
     node helper/site/job.js copy --ok remove=10,rewrites=6    writes the test copy only, never published
     node helper/site/job.js write --ok ...       writes the real site's lists and stops before publishing
     node helper/site/job.js now [--ok ...] [--staged <id>]    the whole run, by hand

   IN ORDER: 1. nothing of anyone else's may be waiting: Framer's own list of unpublished changes must be empty, or exactly
   what our last run left, and the test address must hold nothing the real address doesn't (--staged <id> is a person's yes to
   that one version). Someone's half-finished page is never put live by us. 2. framer.js writes the plan, which checks every
   limit itself. 3. The lists are read back and must match the plan. 4. Publish to the test address, wait until Framer says it is
   ready, and only then move that version to the real address. 5. The real address must show the new version.
   Any stop throws or answers `aborted`, so Matt is emailed (heartbeat.js), and the real site stays as it was.

   FILES in the helper's home: framer.json, the keys, { "site": "...", "copy": "..." } (each opens one project; made by Matt, read only
   in keyOf, never printed); site-on.json, { "on": true }, the daily job's switch; site-run.json, { day, left, version, live }:
   the last day it ran, what our writing left waiting, and the last version we made and the last one we put live; while
   those differ, the next run publishes again even with nothing new to write. One run a day, whatever happens to it.
   A copy of the site's homes is kept beside the report before each write (exports\team-site, not in git: it holds prices). */
'use strict';
const fs = require('fs'), path = require('path');
const P = require('./plan.js'), S = require('./framer.js');

const KEY_FILE = 'framer.json', ON_FILE = 'site-on.json', RUN_FILE = 'site-run.json';
const ADDRESS = 'www.gvcrealestateteam.com', READY_MS = 10 * 60 * 1000, SHOWN_MS = 3 * 60 * 1000;

const homeDir = () => process.env.GVC_HELPER_HOME || path.join(require('os').homedir(), '.gvc-helper');
const nyDay = d => d.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const json = (home, f) => { try { return JSON.parse(fs.readFileSync(path.join(home, f), 'utf8').replace(/^\uFEFF/, '')); } catch (e) { return null; } };
const ready = home => { try { return fs.existsSync(path.join(home, KEY_FILE)) && (json(home, ON_FILE) || {}).on === true; } catch (e) { return false; } };
function keyOf(home, which) {
  const k = json(home, KEY_FILE), v = k && k[which];
  if (typeof v !== 'string' || !v.trim()) throw new Error(KEY_FILE + ' is missing, isn\'t valid JSON, or has no "' + which + '" key.');
  return v.trim();
}
const save = (home, d) => { const f = path.join(home, RUN_FILE); fs.writeFileSync(f + '.tmp', JSON.stringify(d)); fs.renameSync(f + '.tmp', f); };

async function read(client) {
  const rows = await client.select('de_listings', { kind: 'sale', feed: 'featured' }, 'de_listing_id,kind,feed,last_seen,gvc_listed,ignored,property_id,raw');
  const jobs = await client.select('properties', {}, 'id,label,side,stage,core,de_listing_id,milestones');
  return { rows, jobs };
}

/* Framer's list of what a publish would put live, as one sorted list of words */
async function waiting(framer) {
  const c = await framer.getChangedPaths();
  return ['added', 'removed', 'modified'].flatMap(k => (c[k] || []).map(p => k + ' ' + p)).sort();
}
const sameList = (a, b) => JSON.stringify(a) === JSON.stringify(b || []);

async function first(list) { for await (const x of list) return x; return null; }

/* '' or why the site can't be touched: something of someone else's would go live with ours */
async function others(framer, state, staged) {
  const w = await waiting(framer);
  if (w.length && !sameList(w, state.left)) return 'someone\'s changes are waiting in Framer: ' + w.slice(0, 8).join(', ') + (w.length > 8 ? ' and ' + (w.length - 8) + ' more' : '') + '.';
  const info = await framer.getPublishInfo(), newest = await first(framer.listDeployments(1));
  const behind = info.staging && (!info.production || info.staging.deploymentTime > info.production.deploymentTime);
  if (behind && !(newest && [staged, state.version].includes(newest.id))) return 'the test address holds a version the real address doesn\'t (' + (newest ? newest.id : 'unknown') + '): a person has to look at it first.';
  return '';
}

async function publish(framer, o) {
  const pause = o.pause || (ms => new Promise(r => setTimeout(r, ms))), get = o.look || (async u => (await fetch(u, { headers: { 'cache-control': 'no-cache' } })).text());
  const shown = async () => { const m = /<!-- Published ([^>]+?) -->/.exec(await get('https://' + ADDRESS + '/?v=' + Date.now())); return m ? m[1] : ''; };
  const was = await shown(), id = (await framer.publish()).deployment.id;
  o.made(id);
  let d = await framer.getDeployment(id);
  for (let t = 0, w = 1000; d.status === 'pending' || d.status === 'optimizing'; w = Math.min(w * 2, 10000)) {
    if (t >= READY_MS) throw new Error('Framer was still preparing the new version after 10 minutes. The real site is as it was.');
    await pause(w); t += w; d = await framer.getDeployment(id);
  }
  if (d.status !== 'ready') throw new Error('Framer could not prepare the new version. The real site is as it was.');
  for await (const i of framer.getDeploymentIssues(id)) if (i.severity === 'error') throw new Error('Framer found a fault in the new version: ' + i.message + ' The real site is as it was.');
  const hosts = (await framer.deploy(id)).map(h => h.hostname);
  if (!hosts.includes(ADDRESS)) throw new Error('Framer did not put the new version on ' + ADDRESS + '.');
  for (let t = 0; ; t += 10000) {
    const now = await shown().catch(() => '');
    if (now && now !== was) return { version: id, published: now };
    if (t >= SHOWN_MS) throw new Error(ADDRESS + ' still shows the old version.');
    await pause(10000);
  }
}

/* o.only: 'look' (nothing written), 'copy' (the test copy), 'write' (the real lists, not published) or none for the whole run */
async function run(o) {
  const home = o.home || homeDir(), at = o.now || new Date(), log = o.log || (m => console.log(m)), copy = o.only === 'copy';
  const state = json(home, RUN_FILE) || {};
  if (!o.only && !o.byHand) {
    if (state.day === nyDay(at)) return { ok: true, skipped: 'Already run today.' };
    save(home, Object.assign(state, { day: nyDay(at) }));   // written first, so a crash can't start it again the same day
  }
  const framer = await (o.open || S.open)(copy ? S.COPY : S.SITE, keyOf(home, copy ? 'copy' : 'site'));
  try {
    const { rows, jobs } = await read(o.client);
    const plan = P.wanted(rows, jobs, at), items = await S.read(framer), diff = P.compare(items, plan);
    const stop = P.hold(items, diff, plan, o.ok, at), foreign = copy ? '' : await others(framer, state, o.staged);
    const report = P.report(diff, plan) + (stop ? '\nHeld: ' + stop + '\n' : '') + (foreign ? '\nHeld: ' + foreign + '\n' : '');
    if (o.keep) o.keep({ report, plan, diff, items });
    if (o.only === 'look') return { ok: true, report, waiting: await waiting(framer) };
    if (foreign || stop) return { ok: false, aborted: 'The team website was not updated: ' + (foreign || stop) };
    const change = diff.add.length + diff.remove.length + diff.update.length;
    let did = { added: 0, removed: 0, updated: 0 };
    if (change) {
      did = await S.write(framer, plan, o.ok, at);
      const after = P.compare(await S.read(framer), plan);
      if (!copy) save(home, Object.assign(state, { left: await waiting(framer) }));
      if (after.add.length + after.remove.length + after.update.length) throw new Error('The website\'s list doesn\'t match what was written. Nothing was published.');
    }
    if (copy || o.only === 'write') return Object.assign({ ok: true }, did, { waiting: await waiting(framer) });
    if (!change && !(state.left || []).length && state.version === state.live) { log('team website: nothing to change'); return { ok: true, added: 0, removed: 0, updated: 0 }; }
    const p = await publish(framer, { pause: o.pause, look: o.look, made: id => save(home, Object.assign(state, { version: id, left: [] })) });
    save(home, Object.assign(state, { live: p.version }));
    log('team website: ' + did.added + ' added, ' + did.removed + ' removed, ' + did.updated + ' updated, live');
    return Object.assign({ ok: true }, did, p);
  } finally { await framer.disconnect(); }
}

module.exports = { run, ready, others, publish, waiting, keyOf };

if (require.main === module) {
  const [what, ...rest] = process.argv.slice(2), arg = n => { const i = rest.indexOf(n); return i === -1 ? '' : rest[i + 1] || ''; };
  const { loadConfig, MAIN_EXPORTS } = require('../config.js');
  const keep = k => {
    const dir = path.join(MAIN_EXPORTS, 'team-site', new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '-' + what);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'changes.txt'), k.report); fs.writeFileSync(path.join(dir, 'before.json'), JSON.stringify(k, null, 1));
    console.log(k.report + '\nSaved in ' + dir);
  };
  (async () => {
    if (!['look', 'copy', 'write', 'now'].includes(what)) throw new Error('Say one of: look, copy, write, now.');
    const ok = Object.fromEntries(arg('--ok').split(',').filter(Boolean).map(x => { const [k, n] = x.split('='); return [k, Number(n)]; }));
    const cfg = loadConfig(), r = await run({ client: require('../supabase.js').createClient(cfg), home: cfg.home, ok, staged: arg('--staged'), byHand: true, only: what === 'now' ? '' : what, keep });
    delete r.report; console.log(JSON.stringify(r, null, 1));
    if (!r.ok) process.exitCode = 1;
  })().catch(e => { console.error(e.message); process.exitCode = 1; });
}
