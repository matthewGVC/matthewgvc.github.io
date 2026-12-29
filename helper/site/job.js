/* helper/site/job.js: the team website's listings, brought up to date once a day (Matt, 2026-12-28).

     run({ client, home, now, open, look, ok, stop })   the daily job (runner.js, schedule.js `site`)
     node helper/site/job.js look                 reads the site and says what would change and what is waiting in Framer. Writes nothing
     node helper/site/job.js copy --ok remove=10,rewrites=6    writes the test copy only, never published
     node helper/site/job.js write --ok ...       writes the real site's lists and stops before publishing
     node helper/site/job.js now [--ok ...] [--staged <id>] [--waiting <code>]    the whole run, by hand

   IN ORDER: 1. nothing may be waiting in Framer, and the test address may hold nothing the real address doesn't, except a version
   of ours that never reached it. A list of page names can't prove whose edits they are, so the daily run never publishes what it
   finds waiting, even what an earlier run of its own left half done: a person looks, then says yes by hand (--waiting <code>, the
   code `look` prints for that exact list; --staged <id>, for that one version). 2. framer.js writes the plan, which checks every
   limit itself. 3. The lists are read back and must match the plan, and only the pages of the homes just written may now be
   waiting. 4. That is checked again, then: publish to the test address, wait until Framer says it is ready, and only then move
   that version to the real address, if nobody published in the meantime. 5. The real address must show the new version.
   Any stop throws or answers `aborted`, so Matt is emailed (heartbeat.js).

   FILES in the helper's home: framer.json, the keys, { "site": "...", "copy": "..." } (each opens one project; made by Matt, read only
   in keyOf, never printed); site-on.json, { "on": true }, the daily job's switch; site-run.json, { day, ended, bad, version, live }:
   the last day it ran, whether that run ended well and what stopped it, and the last version we made and the last one we put live
   (while those differ, the next run publishes again even with nothing new to write) and `tried`, the last one we moved to the real
   address, whether or not it was seen there, and `over`, what the real address showed when we made ours; site-seen.json, { version, lists }, a print of every entry on the site's lists as of the
   newest version; site-run.lock, while a run is on. One daily run a day, whatever happens to it.
   A copy of the site's homes is kept beside the report before each write (exports\team-site, not in git: it holds prices). */
'use strict';
const fs = require('fs'), path = require('path');
const P = require('./plan.js'), S = require('./framer.js');

const KEY_FILE = 'framer.json', ON_FILE = 'site-on.json', RUN_FILE = 'site-run.json', SEEN_FILE = 'site-seen.json', LOCK_FILE = 'site-run.lock';
const AT = [7, 30];   // this computer's clock, as schedule.js
const PAGE = '/property/', ADDRESS = 'www.gvcrealestateteam.com', READY_MS = 10 * 60 * 1000, SHOWN_MS = 3 * 60 * 1000, RUN_MS = 25 * 60 * 1000;

const homeDir = () => process.env.GVC_HELPER_HOME || path.join(require('os').homedir(), '.gvc-helper');
const pcDay = d => d.toLocaleDateString('en-CA');   // the day its 7:30 belongs to: late evening here is already tomorrow in New York
const json = (home, f) => { try { return JSON.parse(fs.readFileSync(path.join(home, f), 'utf8').replace(/^\uFEFF/, '')); } catch (e) { return null; } };
const ready = home => { try { return fs.existsSync(path.join(home, KEY_FILE)) && (json(home, ON_FILE) || {}).on === true; } catch (e) { return false; } };
function keyOf(home, which) {
  const k = json(home, KEY_FILE), v = k && k[which];
  if (typeof v !== 'string' || !v.trim()) throw new Error(KEY_FILE + ' is missing, isn\'t valid JSON, or has no "' + which + '" key.');
  return v.trim();
}
const save = (home, d, name) => { const f = path.join(home, name || RUN_FILE); fs.writeFileSync(f + '.tmp', JSON.stringify(d)); fs.renameSync(f + '.tmp', f); };

async function read(client) {
  const rows = await client.select('de_listings', { kind: 'sale', feed: 'featured' }, 'de_listing_id,kind,feed,last_seen,gvc_listed,ignored,property_id,raw');
  const jobs = await client.select('properties', {}, 'id,label,side,stage,core,de,de_listing_id,milestones');
  return { rows, jobs };
}

/* what a publish would put live, as one sorted list of words: the pages Framer names, and the list entries that aren't as they were last
   published (`seen`), which Framer doesn't name. An entry's print is in its line, so a second edit to the same one shows too */
async function waiting(framer, seen) {
  const c = await framer.getChangedPaths(), pages = ['added', 'removed', 'modified'].flatMap(k => (c[k] || []).map(p => k + ' ' + p));
  if (seen === false) return pages.sort();   // the test copy is never published
  const now = await S.prints(framer), was = (seen && seen.lists) || {};   // no record: everything on the lists counts as waiting
  return pages.concat([...new Set([...Object.keys(was), ...Object.keys(now)])].filter(k => was[k] !== now[k]).map(k => (!was[k] ? 'new ' : !now[k] ? 'gone ' : 'edited ') + k + ' #' + (now[k] || ''))).sort();
}
const bare = l => l.replace(/ #\w*$/, '');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const codeOf = list => (list.length ? require('crypto').createHash('sha256').update(list.join('\n')).digest('hex').slice(0, 8) : '');
/* one waiting line in words a person can act on: these reach Matt's email */
const KINDS = { Property: 'home', Blog: 'blog post', 'Team Members': 'team member', Locations: 'location', FAQs: 'question', Testimonials: 'testimonial' };
const said = l => {
  const m = /^(new|gone|edited) (.+?)\/(.*)$/.exec(bare(l)), p = /^(added|removed|modified) (.*)$/.exec(l);
  if (m) return ({ new: 'a new ', gone: 'a removed ', edited: 'a changed ' })[m[1]] + (KINDS[m[2]] || m[2] + ' entry') + ' (' + m[3].replace(/-/g, ' ') + ')';
  return p ? (p[1] === 'modified' ? 'an edited' : p[1] === 'added' ? 'a new' : 'a removed') + ' page (' + p[2] + ')' : l;
};
const some = w => w.slice(0, 8).map(said).join(', ') + (w.length > 8 ? ' and ' + (w.length - 8) + ' more' : '');

async function newest(framer) { for await (const x of framer.listDeployments(1)) return x.id; return ''; }

const shows = info => (info.production ? info.production.deploymentTime : 0);   // when the version on the real address was made, which says which one it is
const isBehind = info => !info.production || !info.staging || info.staging.deploymentTime > info.production.deploymentTime;

/* '' or why the site can't be touched: something nobody has said yes to would go live with ours */
async function others(framer, state, yes, w) {
  const info = await framer.getPublishInfo(), id = await newest(framer);
  const why = [];
  if (w.length && codeOf(w) !== yes.waiting) why.push('these are waiting to be published, someone\'s edits or an update of ours that didn\'t finish: ' + some(w) + '. A person has to look at them first (code ' + codeOf(w) + ').');
  /* with no test address, Framer's publish goes straight to the real one */
  if (!info.staging) return 'Framer shows no test address for it, so a new version would go straight to the real one.';
  const behind = isBehind(info);
  /* a version of ours that never reached the real address, while that still shows what it showed when we made it. Once we moved it
     there, or the real address changed, a step back to an older version was a person's */
  const ours = state.version && ![state.live, state.tried].includes(state.version) && state.over === shows(info) ? state.version : '';
  if (behind && !(id && [yes.staged, ours].includes(id))) why.push('the test address holds a version the real address doesn\'t (' + (id || 'unknown') + '), someone\'s or an update of ours that didn\'t finish: a person has to look at it first.');
  return why.join(' Also, ');
}

/* what is waiting now that wasn't before we wrote, and isn't the page of a home we wrote */
function strangers(before, after, items, diff) {
  const slugs = new Map(items.map(i => [i.id, i.slug]));
  const mine = new Set([...diff.add.map(h => h.slug), ...[...diff.remove, ...diff.update].map(x => slugs.get(x.id))].flatMap(x => [PAGE + x, S.COLLECTION + '/' + x]));
  return after.filter(l => !before.includes(l) && !mine.has(bare(l).slice(l.indexOf(' ') + 1)));
}

const page = async u => {
  const r = await fetch(u, { headers: { 'cache-control': 'no-cache' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(ADDRESS + ' answered ' + r.status + '.');
  return r.text();
};

/* o.waiting, o.newest and o.over (what the real address showed): as they were when the run began; anything else by now is someone's, and stops it */
async function publish(framer, o) {
  const pause = o.pause || (ms => new Promise(r => setTimeout(r, ms))), get = o.look || page;
  const shown = async () => { const m = /<!-- Published ([^>]+?) -->/.exec(await get('https://' + ADDRESS + '/?v=' + Date.now())); return m ? m[1] : ''; };
  const was = await shown();
  if (!was) throw new Error('Could not read which version ' + ADDRESS + ' shows. Nothing was published.');
  if (!same(await waiting(framer, o.seen), o.waiting) || await newest(framer) !== o.newest) throw new Error('Someone changed or published the site in Framer during the update. Nothing was published.');
  if (shows(await framer.getPublishInfo()) !== o.over) throw new Error('Someone changed the version on ' + ADDRESS + ' during the update. Nothing was published.');
  const made = await framer.publish(), id = made.deployment.id;
  o.made(id);
  if ((made.hostnames || []).some(h => h.hostname === ADDRESS && h.deploymentId === id)) throw new Error('Framer put the new version straight on ' + ADDRESS + ', before it was checked. Look at the real site now.');
  let d = await framer.getDeployment(id);
  for (let t = 0, w = 1000; d.status === 'pending' || d.status === 'optimizing'; w = Math.min(w * 2, 10000)) {
    if (t >= READY_MS) throw new Error('Framer was still preparing the new version after 10 minutes. The real site is as it was.');
    await pause(w); t += w; d = await framer.getDeployment(id);
  }
  if (d.status !== 'ready') throw new Error('Framer could not prepare the new version. The real site is as it was.');
  for await (const i of framer.getDeploymentIssues(id)) if (i.severity === 'error') throw new Error('Framer found a fault in the new version: ' + i.message + ' The real site is as it was.');
  if (shows(await framer.getPublishInfo()) !== o.over) throw new Error('Someone changed the version on ' + ADDRESS + ' while ours was being prepared. Theirs was left as it is.');
  if (await newest(framer) !== id) throw new Error('Someone published the site while ours was being prepared. Ours was not put on the real address.');
  o.tried(id);   // before the call, because its answer can be lost
  const hosts = (await framer.deploy(id)).map(h => h.hostname);
  if (!hosts.includes(ADDRESS)) throw new Error('Framer did not say the new version is on ' + ADDRESS + '. It may be live already: look at the real site.');
  for (let t = 0; ; t += 10000) {
    const now = await shown().catch(() => '');
    if (now && now !== was) return { version: id, published: now };
    if (t >= SHOWN_MS) throw new Error(ADDRESS + ' still shows the old version.');
    await pause(10000);
  }
}

/* one run at a time, the daily one or one by hand; a lock older than an hour is from a run that died */
function lock(home) {
  const f = path.join(home, LOCK_FILE);
  try { if (Date.now() - fs.statSync(f).mtimeMs > 60 * 60 * 1000) fs.unlinkSync(f); } catch (e) { /* none */ }
  try { fs.writeFileSync(f, String(process.pid), { flag: 'wx' }); } catch (e) { throw new Error('Another update of the team website is running.'); }
  return () => { try { fs.unlinkSync(f); } catch (e) { /* gone */ } };
}

/* o.only: 'look' (nothing written), 'copy' (the test copy), 'write' (the real lists, not published) or none for the whole run */
async function run(o) {
  const home = o.home || homeDir(), at = o.now || new Date(), daily = !o.only && !o.byHand, state = json(home, RUN_FILE) || {};
  /* a restart in the small hours is not its turn: it comes after the morning's Elliman read, and has one run a day */
  if (daily && at.getHours() * 60 + at.getMinutes() < AT[0] * 60 + AT[1]) return { ok: true, skipped: 'Not before 7:30.' };
  if (daily && state.day === pcDay(at)) return state.ended ? { ok: true, skipped: 'Already run today.' } : { ok: false, aborted: state.bad || 'Today\'s update of the team website stopped before it finished.' };
  const unlock = lock(home), note = d => save(home, Object.assign(state, d));
  try {
    if (daily) note({ day: pcDay(at), ended: false, bad: '' });   // written first, so a crash can't start it again the same day
    const r = await work(o, home, at, state, note);
    if (daily) note({ ended: !!r.ok, bad: r.aborted || '' });
    return r;
  } catch (e) { if (daily) note({ bad: e.message }); throw e; } finally { unlock(); }
}

async function work(o, home, at, state, note) {
  const log = o.log || (m => console.log(m)), copy = o.only === 'copy';
  let timer; const late = new Promise((y, n) => { timer = setTimeout(() => n(new Error('Framer didn\'t answer in time. Look at what is waiting there, and at the real site.')), o.limit || RUN_MS); });
  const opening = Promise.resolve((o.open || S.open)(copy ? S.COPY : S.SITE, keyOf(home, copy ? 'copy' : 'site')));
  try { return await Promise.race([opening.then(framer => steps(o, framer, home, at, state, note, log, copy)), late]); } finally {
    clearTimeout(timer);
    await Promise.race([opening.then(framer => framer.disconnect()), new Promise(y => setTimeout(y, 5000))]).catch(() => {});
  }
}

async function steps(o, framer, home, at, state, note, log, copy) {
  const { rows, jobs } = await read(o.client), last = copy ? '' : await newest(framer), over = copy ? 0 : shows(await framer.getPublishInfo());   // read before anything else: a change on the real address from here on is someone's
  /* the lists as last published by us. A person may have published since, but Framer can't say which list edits went out with it and
     which came after, so the record is never brought up to date by itself: whatever differs waits for a yes */
  const seen = copy ? false : json(home, SEEN_FILE);
  const before = await waiting(framer, seen);
  const plan = P.wanted(rows, jobs, at), items = await S.read(framer), diff = P.compare(items, plan);
  const stop = P.hold(items, diff, plan, o.ok, at), foreign = copy ? '' : await others(framer, state, { staged: o.staged, waiting: o.waiting }, before);
  const report = P.report(diff, plan) + (stop ? '\nHeld: ' + stop + '\n' : '') + (foreign ? '\nHeld: ' + foreign + '\n' : '');
  if (o.keep) o.keep({ report, plan, diff, items });
  if (o.only === 'look') return { ok: true, report, waiting: before, code: codeOf(before) };
  if (foreign || stop) return { ok: false, aborted: 'The team website was not updated: ' + (foreign || stop) };
  const change = diff.add.length + diff.remove.length + diff.update.length;
  let did = { added: 0, removed: 0, updated: 0 }, now = before;
  if (change) {
    did = await S.write(framer, plan, o.ok, at);
    const after = P.compare(await S.read(framer), plan);
    now = await waiting(framer, seen);
    if (after.add.length + after.remove.length + after.update.length) throw new Error('The website\'s list doesn\'t match what was written. Nothing was published.');
  }
  const odd = strangers(before, now, items, diff);
  if (copy || o.only === 'write') return Object.assign({ ok: true }, did, { waiting: now, code: codeOf(now), strangers: odd });
  if (odd.length) throw new Error('Someone edited the site in Framer during the update: ' + some(odd) + '. Nothing was published.');
  if (!change && !now.length && !o.staged && (state.version || '') === (state.live || '')) { log('team website: nothing to change'); return Object.assign({ ok: true }, did); }
  const lists = await S.prints(framer);
  const p = await publish(framer, { pause: o.pause, look: o.look, waiting: now, newest: last, over, seen, tried: id => note({ tried: id }), made: id => { note({ version: id, over }); save(home, { version: id, lists }, SEEN_FILE); } });
  note({ live: p.version });
  log('team website: ' + did.added + ' added, ' + did.removed + ' removed, ' + did.updated + ' updated, live');
  return Object.assign({ ok: true }, did, p);
}

/* keeps each report, and the homes as they were before a write, in the exports folder (they hold prices); the daily run keeps only days with something to say */
const keeper = (what, dirOf, quiet) => k => {
  if (quiet && !(k.diff.add.length + k.diff.remove.length + k.diff.update.length)) return '';
  const dir = path.join(dirOf, 'team-site', new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '-' + what);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'changes.txt'), k.report); fs.writeFileSync(path.join(dir, 'before.json'), JSON.stringify(k, null, 1));
  return dir;
};

module.exports = { run, read, ready, others, publish, waiting, keyOf, keeper };

if (require.main === module) {
  const [what, ...rest] = process.argv.slice(2), arg = n => { const i = rest.indexOf(n); return i === -1 ? '' : rest[i + 1] || ''; };
  const { loadConfig, MAIN_EXPORTS } = require('../config.js');
  const keep = k => console.log(k.report + '\nSaved in ' + keeper(what, MAIN_EXPORTS)(k));
  (async () => {
    if (!['look', 'copy', 'write', 'now'].includes(what)) throw new Error('Say one of: look, copy, write, now.');
    const ok = Object.fromEntries(arg('--ok').split(',').filter(Boolean).map(x => { const [k, n] = x.split('='); return [k, Number(n)]; }));
    const cfg = loadConfig(), r = await run({ client: require('../supabase.js').createClient(cfg), home: cfg.home, ok, staged: arg('--staged'), waiting: arg('--waiting'), byHand: true, only: what === 'now' ? '' : what, keep });
    delete r.report; console.log(JSON.stringify(r, null, 1));
    if (!r.ok) process.exitCode = 1;
  })().catch(e => { console.error(e.message); process.exitCode = 1; });
}
