/* helper/pipeline.js: the daily ND Pipeline read (stage R1, docs/superpowers/plans/2026-12-18-0100-r1-one-pipeline.md).

   It reads Jonathan's Asana project, ND Pipeline, through helper/asana/client.js (GET only): the sections, then the tasks.
   It keeps a development line's name, section, town, State, number of homes, company, target window and listing dates
   (helper/asana/allow.js keepPipelineTask: six fields picked by gid, every other field dropped) and stores one row per
   task in dev_pipeline (migration 0039) as the helper's own account. Nothing else of the task is kept, stored or logged.

     run({ client, asana, cfg, home, now, log, links, force })
         client   helper/supabase.js's client (select, upsert, update)
         asana    helper/asana/client.js's createAsana(cfg)
         cfg      loadConfig(): cfg.asana.pipeline (the project gid) and cfg.asana.pipelineFields (the six field gids)
         links    { '<pipeline task gid>': { slug, lot } }: which development a line belongs to, and its lot ('1', '2').
                  assets/js/dev-pipeline.js holds the map (its LINKS); with none given, it is taken from there if that
                  file exists, else {}. A gid not in the map stays unlinked: no fuzzy matching, ever.
                  After the map come the lines a development was started from, kept in its own facts (facts.pipeline, R12).
                  A line whose task is a listing's own under a development (a home's task moved here from TJ New Dev, D169) joins that
                  development, by the task's id only, its lot from the listing's unit.
         force    a hand run (`node helper/pipeline.js now`): ignores the run file, never the caps

   THE RULES
   - Caps in code: the task read stops with an error past 3 pages (300 tasks) and nothing is written; one run a New
     York day, kept in <home>\pipeline-run.json ({ day }) and written BEFORE the first request, so a failure, a crash or a
     restart never reads twice in a day. A damaged run file counts as already run today and is overwritten.
   - state is stored resolved, as the workspace's market code (NYC, NJ, FL) or null: the linked development's market
     when the line has a link, else the line's State field (full names, via GVC_MARKETS.byState), else null.
   - listing_date is stored only when it is in the past (ND Pipeline also uses that column for hoped-for dates).
   - A task that no longer comes back is asked about by itself (helper/asana/ask.js, 40 a run at most) and gets gone_at only when Asana
     says it is deleted or no longer in the project (D167); one that returns has it cleared. Rows are never deleted.
   - A line with "[Duplicate]" in its name is saved as gone, so the board never draws a home twice; without the word it is back.
   - A buyer's or a tenant's deal (its Deal Side; its title can be a client's name) is never saved and never logged by name. A line that becomes one is
     emptied and marked gone that day, whatever was pressed here since. Our own purchase (buy_side_answers, 0091) stays. When no task has a Deal Side
     field at all, nobody can tell, so nothing is saved.
   - An answer with no lines at all is a failed read: nothing is saved or marked.
   - A failed read writes one line to the helper's log and stores nothing.

   scripts/test-pipeline.js holds this file to all of the above with a fake Asana and a fake database. */
'use strict';

const fs = require('fs');
const path = require('path');
const C = require('./fub/counts.js');
const MK = require('../assets/js/markets.js');
const MAP = require('../assets/js/asana-map.js');
const { askAll } = require('./asana/ask.js');
const { isDuplicate } = require('./asana/link.js');
const { keepPipelineTask, PIPELINE_FIELDS } = require('./asana/allow.js');

const MAX_PAGES = 3, MAX_ASKED = 40;
const RUN_FILE = 'pipeline-run.json';
const nowMs = now => (typeof now === 'function' ? +now() : now !== undefined && now !== null ? +now : Date.now());

function defaultLinks() {
  const f = path.join(__dirname, '..', 'assets', 'js', 'dev-pipeline.js');
  try { return fs.existsSync(f) && require(f).LINKS || {}; } catch (e) { return {}; }
}

/* pipeline-run.json: none, a day, or damaged */
function readRun(file) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); }
  catch (e) { return e.code === 'ENOENT' ? { state: 'none' } : { state: 'damaged' }; }
  try { const d = JSON.parse(raw); if (d && typeof d.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.day)) return { state: 'ok', day: d.day }; }
  catch (e) { /* damaged */ }
  return { state: 'damaged' };
}
function writeRun(file, day) {
  try { fs.writeFileSync(file, JSON.stringify({ day })); return true; } catch (e) { return false; }
}

const dateOnly = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
/* a text field kept as one plain string: a multi-select's list is joined with ", ", anything else that is not a string is null */
const plain = v => {
  if (Array.isArray(v)) v = v.map(x => (typeof x === 'string' ? x.trim() : '')).filter(Boolean).join(', ');
  return typeof v === 'string' && v.trim() ? v.trim() : null;
};
const units = v => { const n = Number(v); return v !== null && v !== undefined && v !== '' && Number.isFinite(n) ? Math.round(n) : null; };

async function run(o) {
  const { client, asana, cfg, home } = o, log = o.log || (m => console.log(m));
  const at = new Date(nowMs(o.now)), today = C.nyDay(at);
  const links = o.links || defaultLinks();
  const project = cfg.asana.pipeline, fieldGids = cfg.asana.pipelineFields;
  const stop = why => { log('pipeline ' + today + ': not read (' + why + ')'); return { ok: false, aborted: 'The pipeline list was not read (' + why + ').' }; };

  const runFile = path.join(home, RUN_FILE), seen = readRun(runFile);
  if (!o.force) {
    if (seen.state === 'damaged') { writeRun(runFile, today); return stop('its run file was damaged; it starts fresh tomorrow'); }
    if (seen.state === 'ok' && seen.day === today) return { ok: true, skipped: 'Already read today.' };
  }
  if (!writeRun(runFile, today)) return stop('its run file could not be written');

  let sections, tasks;
  try {
    sections = await asana.get('/projects/' + project + '/sections', { opt_fields: 'name' }, { maxPages: MAX_PAGES });
    tasks = await asana.get('/projects/' + project + '/tasks', { opt_fields: PIPELINE_FIELDS }, { maxPages: MAX_PAGES });
  } catch (e) { return stop(e && e.message ? e.message : 'Asana could not be read'); }
  if (!tasks.length) return stop('Asana sent no lines');
  const all = tasks.map(raw => keepPipelineTask(raw, project, fieldGids));
  if (all.every(t => t.side === undefined)) return stop('its Deal Side field is not there');

  try {
    const devs = await client.select('dev_projects', {}, 'id,slug,market,facts');
    const bySlug = new Map(devs.map(d => [d.slug, d]));
    // the lines a development was started from (R12): facts.pipeline = [{ gid, lot }]; one two developments claim links neither
    const claims = new Map();
    devs.forEach(d => { const p = d.facts && d.facts.pipeline; (Array.isArray(p) ? p : []).forEach(x => { const g = x && x.gid ? String(x.gid) : ''; if (g) claims.set(g, claims.has(g) && claims.get(g).dev !== d ? { dev: null } : { dev: d, lot: x.lot }); }); });
    const existing = await client.select('dev_pipeline', {}, 'asana_gid,name,gone_at,touched_at');
    // a buyer's or a tenant's deal. Answers that can't be read stop the read: a line that is ours would be emptied
    const ours = new Set((await client.select('buy_side_answers', null, 'task_gid,ours') || []).filter(a => a.ours === true).map(a => String(a.task_gid)));
    const clients = new Set(all.filter(t => MAP.isClientSide({ fields: { 'Deal Side': t.side } }) && !ours.has(String(t.gid))).map(t => String(t.gid)));
    const homes = devs.length ? (await client.select('properties', {}, 'asana_gid,dev_project_id,unit:core->>unit', { where: ['dev_project_id=in.(' + devs.map(d => d.id).join(',') + ')'] })) || [] : [];
    const homeOf = new Map(homes.filter(p => p.asana_gid && p.dev_project_id).map(p => [String(p.asana_gid), p]));
    const lotNo = unit => (/^(?:house\s+)?(\d+)$/i.exec(String(unit || '').trim()) || [])[1] || null;
    const readAt = at.toISOString();
    const goneAt = new Map(existing.map(r => [r.asana_gid, r.gone_at]));
    for (const r of existing.filter(r => clients.has(String(r.asana_gid)) && (r.name !== null || !r.gone_at))) await client.update('dev_pipeline', { asana_gid: r.asana_gid },
      { name: null, section: null, town: null, state: null, units: null, company: null, window_start: null, window_end: null, est_listing: null, listing_date: null, dev_project_id: null, lot: null, gone_at: r.gone_at || readAt });
    const rows = all.filter(t => !clients.has(String(t.gid))).map(t => {
      const named = Object.prototype.hasOwnProperty.call(links, t.gid) ? links[t.gid] : null;
      const claim = named ? null : claims.get(String(t.gid)) || null, link = named || claim;   // the list in code, then the development's own facts, then a listing's own task
      const own = link ? null : homeOf.get(String(t.gid));
      const dev = claim ? claim.dev : link ? bySlug.get(link.slug) : own ? devs.find(d => d.id === own.dev_project_id) : null;
      const market = (dev && dev.market) || (MK.byState(t.state) || {}).code || null;
      const listing = dateOnly(t.listing);
      return {
        asana_gid: t.gid, name: plain(t.name), section: t.section, town: plain(t.town), state: market, units: units(t.units),
        company: plain(t.company), window_start: dateOnly(t.startOn), window_end: dateOnly(t.dueOn), est_listing: dateOnly(t.estListing),
        listing_date: listing && listing < today ? listing : null, done: t.completed, touched_at: t.modifiedAt, read_at: readAt,
        dev_project_id: dev ? dev.id : null, lot: !dev ? null : own ? lotNo(own.unit) : link.lot !== undefined && link.lot !== null ? String(link.lot) : null,
        gone_at: isDuplicate(t.name) ? goneAt.get(t.gid) || readAt : null
      };
    });
    // a line changed from New Dev since this read began is newer than what was read: it stands until tomorrow's read
    // (read again here: one saved in the seconds this read has taken counts too)
    const last = rows.length ? await client.select('dev_pipeline', {}, 'asana_gid,touched_at') : [];
    const newer = new Set(last.filter(r => Date.parse(r.touched_at) > +at).map(r => String(r.asana_gid)));
    const save = rows.filter(r => !newer.has(String(r.asana_gid)));
    if (save.length) await client.upsert('dev_pipeline', save, 'asana_gid');
    const back = new Set(all.map(t => t.gid));
    const missing = existing.filter(r => !back.has(r.asana_gid) && !r.gone_at);
    const asked = await askAll({ asana, home, key: 'pipeline', lists: [{ gids: missing.map(r => r.asana_gid) }], max: MAX_ASKED, now: at });
    const gone = missing.filter(r => { const a = asked.of(r.asana_gid); return a.state === 'deleted' || (a.state === 'found' && a.projects.indexOf(String(project)) === -1); });
    for (const r of gone) await client.update('dev_pipeline', { asana_gid: r.asana_gid }, { gone_at: readAt });
    log('pipeline ' + today + ': saved ' + rows.length + ' lines from ' + sections.length + ' sections' + (clients.size ? ', ' + clients.size + ' left out as a client\'s deal' : '') + (gone.length ? ', ' + gone.length + ' gone from Asana' : '') +
      (missing.length > gone.length ? ', ' + (missing.length - gone.length) + ' missing but not gone' : ''));
    return { ok: true, saved: rows.length, sections: sections.length, gone: gone.length };
  } catch (e) { return stop('the database refused it' + (e && e.status ? ', HTTP ' + e.status : '')); }
}

module.exports = { run, MAX_PAGES, RUN_FILE };

if (require.main === module) {
  const { loadConfig } = require('./config.js');
  const cfg = loadConfig(), client = require('./supabase.js').createClient(cfg);
  const asana = require('./asana/client.js').createAsana(cfg);
  if (!client.ready() || !asana.ready()) { console.log('No helper account or Asana token yet.'); process.exit(1); }
  if (process.argv[2] !== 'now') { console.log('Usage: node helper/pipeline.js now'); process.exit(1); }
  run({ client, asana, cfg, home: cfg.home, force: true }).then(r => process.exit(r.ok ? 0 : 1), e => { console.log('Stopped: ' + e.message); process.exit(1); });
}
