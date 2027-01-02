/* ============================================================
   ASANA SYNC — reads Asana and writes it into the workspace. It never writes
   to Asana (the team's edits go out through asana-write.js, migration 0021),
   and nothing here touches Drive.

     node helper/asana-sync.js --whoami
     node helper/asana-sync.js --dry-run [--record]
     node helper/asana-sync.js --plan [--fixtures <dir>]
     node helper/asana-sync.js --apply-plan exports/asana-link-plan-<date>.md
     node helper/asana-sync.js --write [--full]
     node helper/asana-sync.js --people

   --whoami      prints the name on the Asana account the token belongs to
   --dry-run     reads the projects through the allowlist and writes
                 exports/asana-dry-run-<date>.md (counts and field names only)
   --record      also saves the KEPT data (never the raw answer) to
                 helper/fixtures/recorded/asana-<date>/ (gitignored); loose-project
                 tasks only when they name a linked development (D65, as the
                 sync keeps them; none when no development is linked or the
                 database can't be read)
   --plan        the first link plan (S5, D54): reads every listing task and
                 writes exports/asana-link-plan-<date>.md/.json for Matt to tick.
                 Reads the database (to match existing jobs) but writes nothing.
   --apply-plan  the first real write: ticked rows become jobs / pitches /
                 development links; everything read is cached
   --write       one sync: tasks changed since the last good run (--full: all)
   --people      reads 👋 People into asana_people
   --fixtures    answers from made-up files instead of Asana (helper/asana/replay.js);
                 refused for anything that would write the real database

     syncNow({ cfg, client, fetch?, fixturesDir?, full?, plan?, kind?, gids?, now? })
       kind 'people' (👋 People), 'events' with gids { [taskGid]: market } (just those tasks,
       the one-minute sync, helper/asana-events.js), anything else the plain read
       → applyRun's result + { report, posts }   one sync at a time; a second call
                                             joins the one running. posts: the 💬 Social
                                             Media project counted per job (asana/posts.js),
                                             { linked, unlinked } or { error }
     planNow({ cfg, client?, fetch?, fixturesDir?, outDir?, date? }) → { plan, files, report }

   Needs asanaToken in the helper's config. Without it: "No Asana token yet…",
   exit 1. Reports hold no figures; the plan names addresses (exports/ is
   gitignored and stays on Matt's PC).
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const { createAsana, NO_TOKEN } = require('./asana/client.js');
const allow = require('./asana/allow.js');
const { isLiveDev } = require('../assets/js/workspace-data.js');
const { recordKept } = require('./asana/record.js');
const { readRun, looseNeedles, namesOne } = require('./asana/read.js');
const { makePlan, writePlanFiles, readPlanFile } = require('./asana/link.js');
const { applyRun } = require('./asana/apply.js');
const { readPosts, applyPosts } = require('./asana/posts.js');
const { replayFetch } = require('./asana/replay.js');

const REPO = path.join(__dirname, '..');

function today() { return new Date().toISOString().slice(0, 10); }

/* [{ label, kind, gid }] for every project the config names */
function projectsOf(asanaCfg) {
  const a = asanaCfg || {}, out = [];
  Object.keys(a.listings || {}).forEach(k => out.push({ label: k, kind: 'listings', gid: a.listings[k] }));
  (a.devs || []).forEach((g, i) => out.push({ label: 'dev-' + (i + 1), kind: 'devs', gid: g }));
  (a.loose || []).forEach((g, i) => out.push({ label: 'loose-' + (i + 1), kind: 'loose', gid: g }));
  return out;
}

function tally(list) {
  const m = {};
  list.forEach(v => { if (v !== null && v !== undefined) m[v] = (m[v] || 0) + 1; });
  return Object.keys(m).sort().map(k => k + ' (' + m[k] + ')').join(', ') || 'none';
}

function reportText(date, projects, listingTasks) {
  const L = ['# Asana dry run, ' + date, '',
    'Read-only. Addresses, names, figures and notes are not in this report.', '', '## Projects', ''];
  projects.forEach(p => {
    L.push('- ' + p.label + ' (' + p.gid + '): ' + (p.error ? 'could not be read: ' + p.error
      : p.tasks + ' tasks (' + p.open + ' open)'));
  });
  L.push('', '## Listing projects', '', 'Listing Status values seen: ' + tally(listingTasks.map(t => t.fields['Listing Status'])),
    '', 'Sections seen: ' + tally(listingTasks.map(t => t.section)), '', '## Kept fields, tasks that fill each', '');
  allow.KEPT_FIELDS.forEach(n => {
    L.push('- ' + n + ': ' + listingTasks.filter(t => t.fields[n] !== null && t.fields[n] !== undefined).length + ' of ' + listingTasks.length);
  });
  const miss = missingOf(projects, listingTasks);
  L.push('', 'missing kept fields: ' + (miss === null ? 'no verdict (a listing project could not be read)' : miss.length ? miss.join(', ') : 'none'), '');
  return L.join('\n');
}

/* a listing project that failed to read leaves a partial set: no verdict */
function missingOf(projects, listingTasks) {
  return projects.some(p => p.kind === 'listings' && p.error) ? null : allow.missingKept(listingTasks);
}

/* a loose task's needles come from a linked development's label: no need to read its schedule, match or scan */
const DEV_COLS = 'id,label,asana_project_gid';
/* the projects the live developments here are linked to: read whether or not a portfolio names them. An archived, finished or paused one's is
   read only when a portfolio still names it, as before, or for two hours after a step in it was changed from the workspace (askedAt: keep-tick.js,
   dev-asks.js), so what that change did in Asana is read here too. Never an archived one's */
const CHANGED_MS = 2 * 3600000;
const justChanged = (d, at) => { const ago = at - Date.parse(d.askedAt || (d.overview || {}).askedAt); return !d.archived_at && ago > -CHANGED_MS && ago < CHANGED_MS; };
const devProjectsOf = (devs, at) => devs.filter(d => isLiveDev(d) || justChanged(d, +(at || new Date()))).map(d => d.asana_project_gid).filter(Boolean);

async function dryRun(opts) {
  const o = opts || {};
  const cfg = o.cfg || require('./config.js').loadConfig();
  const asana = createAsana(cfg, { fetch: o.fetch });
  if (!asana.ready()) return { ok: false, aborted: NO_TOKEN };
  const date = o.date || today();
  const projects = projectsOf(cfg.asana), listingTasks = [];
  // D65: a recorded loose task must name a linked development (o.looseNames, else from the database)
  let looseNames = o.looseNames || [];
  if (o.record && !o.looseNames) {
    try {
      const client = o.client || require('./supabase.js').createClient(cfg);
      if (client.ready()) looseNames = looseNeedles((await client.select('dev_projects', null, DEV_COLS)).filter(d => d.asana_project_gid));
    } catch (e) { looseNames = []; }
  }

  for (const p of projects) {
    try {
      const raw = await asana.get('/projects/' + p.gid + '/tasks', { opt_fields: allow.TASK_FIELDS });
      const kept = raw.map(r => allow.keepTask(r, p.gid));
      p.tasks = kept.length;
      p.open = kept.filter(t => !t.completed).length;
      if (p.kind === 'listings') listingTasks.push.apply(listingTasks, kept);
      if (o.record) recordKept(p.kind === 'listings' ? 'listings-' + p.label : p.label,
        p.kind === 'loose' ? kept.filter(t => namesOne(t.name, looseNames)) : kept, { dir: o.recordDir, date });
    } catch (e) {
      if (e.status === 401 || e.status === 403) return { ok: false, aborted: e.message };
      p.error = e.message;
    }
  }

  const outDir = o.outDir || path.join(REPO, 'exports');
  fs.mkdirSync(outDir, { recursive: true });
  const reportFile = path.join(outDir, 'asana-dry-run-' + date + '.md');
  fs.writeFileSync(reportFile, reportText(date, projects, listingTasks));
  return { ok: true, reportFile, projects, missing: missingOf(projects, listingTasks) };
}

/* ---------- the real sync ---------- */

function asanaFor(cfg, o) {
  const fetch = o.fetch || (o.fixturesDir ? replayFetch(o.fixturesDir) : undefined);
  const c = o.fixturesDir && !cfg.asanaToken ? Object.assign({}, cfg, { asanaToken: 'fixtures' }) : cfg;
  const asana = createAsana(c, { fetch });
  if (!asana.ready()) throw new Error(NO_TOKEN);
  return asana;
}

function summary(run) {
  return { ok: run.ok, aborted: run.aborted || null, full: run.full, listings: run.listings.length, devs: run.devs.length,
    loose: run.loose.length, people: run.people ? run.people.length : null, missing: run.missing, warnings: run.warnings };
}

let running = null;
// joins any running sync whatever its kind: an events call must only reach it inside runAsana (inflight.js)
function syncNow(opts) {
  if (!running) running = syncOnce(opts || {}).finally(() => { running = null; });
  return running;
}

/* Listings a person has put another task behind since the last sync: the stored link names a task the snapshot isn't of. A plain
   read asks only for tasks changed in Asana, so without this they would wait for the 03:00 full read. */
const MAX_RELINKED = 20;
async function relinked(client, warnings) {
  const rows = await client.select('properties', null, 'asana_gid,was:asana->>gid', { order: 'updated_at.desc' });   // the newest first: one that can't be read never holds up the rest
  const has = new Set(rows.map(r => String(r.asana_gid || '')));
  // and a Buy Side task somebody has just said is our own purchase (0091): it has no listing until it is read again
  const ours = (await client.select('buy_side_answers', { ours: true }, 'task_gid', { order: 'answered_at.desc', limit: MAX_RELINKED }).catch(e => {
    const say = 'Buy Side tasks just answered couldn\'t be looked up, so they wait for the next read'; console.log('asana: ' + say + ' (' + e.message + ')'); if (warnings) warnings.push(say + '.'); return [];
  }) || []).map(a => String(a.task_gid)).filter(g => !has.has(g));
  return rows.filter(r => /^\d+$/.test(String(r.asana_gid || '')) && String(r.asana_gid) !== String((r.asana ? r.asana.gid : r.was) || '')).map(r => String(r.asana_gid)).concat(ours).slice(0, MAX_RELINKED);
}

async function syncOnce(o) {
  const cfg = o.cfg || require('./config.js').loadConfig();
  if (o.fixturesDir && !o.client) throw new Error('Refusing to write made-up Asana tasks (fixtures) into the real database.');
  const client = o.client || require('./supabase.js').createClient(cfg);
  if (!client.ready()) throw new Error('No helper account yet: add helperEmail and helperPassword to the helper\'s config.');
  const asana = asanaFor(cfg, o);
  const now = o.now || new Date();
  let run;
  if (o.kind === 'people') run = await readRun({ asana, cfg, only: 'people' });
  // the one-minute sync: just the tasks Asana's events feed named (asana-events.js); no posts
  else if (o.kind === 'events') {
    run = await readRun({ asana, cfg, gids: o.gids || {} });
    // an aborted events read writes no sync_runs row (one a minute would pile up); the caller sees report.ok false
    if (run.ok === false) return { ok: false, changes: 0, created: 0, errors: [{ what: 'aborted', detail: run.aborted }], unlinked: [], report: summary(run) };
  }
  else {
    // only the newest good runs: the last one (for since) and the last few full reads (their open counts)
    const newest = n => ({ order: 'started_at.desc', limit: n });
    const good = { kind: 'asana', ok: true };
    const last = (await client.select('sync_runs', good, 'started_at,finished_at', newest(5))).filter(r => r.finished_at)[0];
    const fulls = (await client.select('sync_runs', Object.assign({ 'totals->>full': 'true' }, good), 'started_at,finished_at,totals', newest(10)))
      .filter(r => r.finished_at && r.totals);
    const lastOpen = {};
    fulls.reverse().forEach(r => Object.assign(lastOpen, r.totals.open || {}));
    const linked = (await client.select('dev_projects', null, DEV_COLS)).filter(d => d.asana_project_gid);   // the needles need only these (egress: the whole row is ~340 KB)
    // which of them are live: a small read of its own, and only when something is linked
    const live = linked.length ? await client.select('dev_projects', null, 'asana_project_gid,status,archived_at,askedAt:overview->>askedAt') : [];
    const full = !!(o.full || o.plan || !last);
    // since is only for the modified_since query; a full read asks for (and details) every task
    const unsaid = [];
    run = await readRun({ asana, cfg, full, since: full ? null : last.started_at, lastOpen, looseNames: looseNeedles(linked), devProjects: devProjectsOf(live, now), also: full ? [] : await relinked(client, unsaid) });
    if (unsaid.length) run.warnings = (run.warnings || []).concat(unsaid);
  }
  const res = await applyRun({ client, run, now, asana, home: o.home || cfg.home, plan: o.plan, asanaListings: cfg.asana && cfg.asana.listings, helperVersion: require('./package.json').version });
  if (res.asked && (res.asked.asked || res.asked.waiting)) console.log('asana: asked about ' + res.asked.asked + ' missing task' + (res.asked.asked === 1 ? '' : 's') + ', ' +
    res.asked.gone + ' listing' + (res.asked.gone === 1 ? '' : 's') + ' marked gone, ' + res.asked.waiting + ' waiting');
  // social posts per job: read whole every run (a few pages); a failure here never fails the sync
  if (o.kind !== 'people' && o.kind !== 'events' && run.ok !== false && cfg.asana && cfg.asana.posts) {
    try {
      const p = await applyPosts({ client, posts: await readPosts(asana, cfg.asana.posts), now });
      res.posts = { linked: p.linked, unlinked: p.unlinked.length };
    } catch (e) { res.posts = { error: e.message }; }
  }
  return Object.assign(res, { report: summary(run) });
}

/* The first link plan: read everything, match it to what the workspace has, write the plan. */
async function planNow(opts) {
  const o = opts || {};
  const cfg = o.cfg || require('./config.js').loadConfig();
  const asana = asanaFor(cfg, o);
  const client = o.client || (o.fixturesDir ? null : require('./supabase.js').createClient(cfg));
  const existing = { properties: [], pitches: [], devs: [] };
  const warnings = [];
  if (client && client.ready()) {
    existing.properties = await client.select('properties');
    existing.pitches = await client.select('pitches');
    existing.devs = await client.select('dev_projects');
  } else warnings.push('No helper account here, so existing jobs weren\'t matched.');
  const run = await readRun({ asana, cfg, full: true, since: null, looseNames: looseNeedles(existing.devs.filter(d => d.asana_project_gid)), devProjects: devProjectsOf(existing.devs) });
  if (!run.ok) return { ok: false, aborted: run.aborted };
  const plan = makePlan(run, existing);
  const date = o.date || today();
  const files = writePlanFiles(plan, o.outDir || path.join(REPO, 'exports', o.fixturesDir ? 'fixture-runs' : ''), date);
  return { ok: true, plan, files, report: Object.assign(summary(run), { warnings: run.warnings.concat(warnings) }) };
}

module.exports = { dryRun, syncNow, relinked, devProjectsOf };

function done(r) {
  const rep = r.report || {};
  if (rep.ok === false) { console.log('Asana sync stopped (nothing changed): ' + rep.aborted); process.exit(1); }
  console.log('Asana sync done: ' + r.changes + ' change(s), ' + r.created + ' new row(s), ' + r.errors.length + ' note(s), ' +
    r.unlinked.length + ' task(s) not linked.');
  if (r.posts) console.log(r.posts.error ? '  social posts not read: ' + r.posts.error : '  social posts: ' + r.posts.linked + ' on a job, ' + r.posts.unlinked + ' tag(s) naming no job.');
  r.errors.forEach(e => console.log('  ' + e.what + ': ' + e.detail));
  (rep.warnings || []).forEach(w => console.log('  warning: ' + w));
  process.exit(r.errors.some(e => e.what === 'no plan') ? 1 : 0);
}
const failed = e => { console.log('Asana sync failed: ' + e.message); process.exit(1); };

if (require.main === module) {
  const a = process.argv.slice(2), arg = k => { const i = a.indexOf(k); return i === -1 ? null : a[i + 1]; };
  const fixturesDir = arg('--fixtures');
  if (a.includes('--plan')) {
    planNow({ fixturesDir }).then(r => {
      if (!r.ok) { console.log('Plan stopped: ' + r.aborted); process.exit(1); }
      console.log('Link plan: ' + r.plan.rows.length + ' row(s), ' + r.plan.rows.filter(x => x.tick).length + ' ticked. Tick it here: ' + r.files.md);
      r.report.warnings.forEach(w => console.log('  warning: ' + w));
    }, failed);
  } else if (a.includes('--apply-plan')) {
    syncNow({ fixturesDir, plan: readPlanFile(arg('--apply-plan')) }).then(done, failed);
  } else if (a.includes('--write')) {
    syncNow({ fixturesDir, full: a.includes('--full') }).then(done, failed);
  } else if (a.includes('--people')) {
    syncNow({ fixturesDir, kind: 'people' }).then(done, failed);
  } else if (a.includes('--whoami')) {
    const asana = createAsana(require('./config.js').loadConfig());
    if (!asana.ready()) { console.log(NO_TOKEN); process.exit(1); }
    asana.whoami().then(me => { console.log(me.name); }, e => { console.log(e.message); process.exit(1); });
  } else if (a.includes('--dry-run')) {
    dryRun({ record: a.includes('--record') }).then(r => {
      // a project Asana refused is listed in the report, not counted as read
      const read = r.ok ? r.projects.filter(p => !p.error).length : 0;
      console.log(!r.ok ? 'Dry run stopped: ' + r.aborted
        : read ? 'Dry run OK: ' + read + ' of ' + r.projects.length + ' project(s) read. Report: ' + r.reportFile
        : 'Dry run: Asana answered but no project could be read. Report: ' + r.reportFile);
      process.exit(r.ok && read ? 0 : 1);
    }, e => { console.log('Dry run failed: ' + e.message); process.exit(1); });
  } else {
    console.log('Usage: node helper/asana-sync.js --whoami | --dry-run [--record] | --plan | --apply-plan <file> | --write [--full] | --people  [--fixtures <dir>]');
  }
}
