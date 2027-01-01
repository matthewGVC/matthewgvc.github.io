/* ============================================================
   ASANA NAME FIX — the helper writes a listing's name in Asana the one way
   (decision 12, stage 2). OFF unless the helper's config says
   "asanaNameFix": true, which Matt sets after reading the dry run.

   What it may write, and nothing else: the task's name; its 📍 City/Hood,
   only when that field is empty on the live task and only as part
   of a rename (from the town the name carried, else the job's hood or
   town); and, only when the config also says "asanaNameFixComment": true
   (off by default: a comment emails the task's followers), one comment (a story) saying what
   changed, holding only the new name and the town. Without it no comment is posted;
   the changes row records each rename. A past deal the history import made (core.history, stage 4) is
   renamed with no comment, and City/Hood only when the rename drops a town from the name
   into an empty City/Hood. A field the task lacks, or a value
   Asana refuses, is left out (logged) and never blocks the rename. Never a
   zip (helper/zip-fill.js, R10), price, commission, contract field or client name. A name ruleName isn't sure of is
   never touched: it is left for Matt (Errors M30).

   A task whose address someone is changing from its page (an asana_writes row of field 'name', helper/address-write.js) is left alone while the
   row waits or is being sent (under ten minutes old) and for ten minutes after it is done.

     planFixes(props, { skip }) → { fixes: [{ gid, propertyId, from, to, town, fill: { hood }, why }], left: [{ gid, propertyId, name, why }] }
         pure. Rows with an Asana task and a stage; skip holds the gids Matt said no to (cfg.nameFixSkip).
         The newest deal wins (decision 13): deals on one place take the base name of the place's
         newest list-side deal, plus " (Rental)" for a rental, when that answer is sure and every
         deal's own name is the same place; otherwise each deal's own answer stands.
     await fixNames({ db, cfg, fetch, now }) → { done, failed, skipped }
         at most 20 a run, each counted before it is sent (notices.js); while automatic changes wait for Matt it does nothing. Each task is read first: a name already the rule (a fix the sync hasn't
         read yet) or changed since the snapshot is skipped. A failure is logged and not tried
         again until the next day.
     await dryRun({ db, cfg, outDir, date }) → { reportFile }   reads only, writes the report

     node helper/asana-name-fix.js --dry-run [--out <dir>]
         writes <dir>/asana-name-fix-<date>.md (default exports\): no Asana call, no database write.

   Loop safety: the rename reaches the deal through the events feed and the sync (name-flow.js);
   the next plan then finds the name already the rule and plans nothing. At most one comment per task, and none by default.
   Requests go through asana-write.js's asanaCall; the token is in one header, never in a log.
   ============================================================ */
'use strict';

const path = require('path'), fs = require('fs');
const N = require('../assets/js/naming.js');
const A = require('../assets/js/address-aliases.js');
const GP = require('../assets/js/places.js');
const { asanaCall, lastLook, valueFor } = require('./asana-write.js');
const { findField } = require('./asana/allow.js');
const NT = require('./notices.js');
const AF = require('../assets/js/address-fix.js');

const HOOD = '📍 City/Hood';
const PER_RUN = 20;
const NOTE = 'Renamed in Asana by the helper (naming rule)';
const TASK_FIELDS = 'name,custom_fields.name,custom_fields.type,custom_fields.resource_subtype,custom_fields.enum_options.name,'
  + 'custom_fields.enum_options.enabled,custom_fields.display_value';
const COLS = 'id,asana_gid,dev_project_id,asana,market,kind,side,stage,place_id,created_at,core';
/* The each-minute run reads only the parts of core and asana it uses (the whole columns came to about 0.64 MB a read):
   the columns come back flat and slim() puts them where the rest of this file looks for them. */
const SLIM_COLS = 'id,asana_gid,dev_project_id,market,kind,side,stage,place_id,created_at,' +
  'c_neighborhood:core->neighborhood,c_city:core->city,c_history:core->history,a_name:asana->name,a_fields:asana->fields';
function slim(r) {
  if (!r || r.core !== undefined || r.asana !== undefined) return r;   // already a whole row
  const out = { id: r.id, asana_gid: r.asana_gid, dev_project_id: r.dev_project_id, market: r.market, kind: r.kind, side: r.side, stage: r.stage, place_id: r.place_id, created_at: r.created_at };
  out.core = { neighborhood: r.c_neighborhood, city: r.c_city, history: r.c_history };
  out.asana = r.a_name == null && r.a_fields == null ? null : { name: r.a_name, fields: r.a_fields };
  return out;
}

const norm = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const blank = v => v === undefined || v === null || norm(v) === '';
const fieldKey = s => norm(s).toLowerCase();

/* the place a name stands for, as ruleName's own guard reads it */
function placeOf(name, market) {
  const s = A.splitName(N.baseName(name));
  return GP.placeKey({ address: s.street, unit: s.unit || (s.house ? 'House ' + s.house : '') }, market);
}

function hoodOf(p) { const f = (p.asana && p.asana.fields) || {}; return f[HOOD]; }

/* what the job itself knows to fill in when a rename happens: its hood (NYC) or town (NJ, FL).
   null for a value the snapshot's field already holds, one the job doesn't know, or the name's own text. */
function fillOf(p, own) {
  const core = p.core || {};
  const place = p.market === 'NYC' ? core.neighborhood : core.city;
  const h = norm(place);
  const leftover = h && fieldKey(h) === fieldKey(N.baseName(p.asana.name));
  const hood = !own.town && blank(hoodOf(p)) && h && !leftover ? h : null;
  return { hood };
}

function answerOf(p) {
  return N.ruleName(p.asana.name, { market: p.market, cityHood: hoodOf(p), rental: p.kind === 'rental', devHouse: !!p.dev_project_id });
}

function planFixes(props, opts) {
  const skip = new Set(((opts && opts.skip) || []).map(String));
  const rows = (props || []).filter(p => p && p.asana_gid && p.stage && p.asana && !blank(p.asana.name));

  // the newest deal wins: per place, the base name every deal on it takes
  const byPlace = new Map();
  rows.forEach(p => { if (p.place_id) byPlace.set(p.place_id, (byPlace.get(p.place_id) || []).concat([p])); });
  const placeBase = new Map();
  byPlace.forEach(deals => {
    if (deals.length < 2) return;
    const lists = deals.filter(d => d.side !== 'buy').sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    if (!lists.length) return;
    const win = answerOf(lists[0]);
    if (!win.sure) return;
    const key = placeOf(win.base, lists[0].market);
    if (!key || !deals.every(d => placeOf(d.asana.name, d.market) === key)) return;
    deals.forEach(d => placeBase.set(d, win.base));
  });

  const fixes = [], left = [];
  rows.forEach(p => {
    const gid = String(p.asana_gid);
    if (skip.has(gid)) return;
    const own = answerOf(p);
    if (!own.sure) { left.push({ gid, propertyId: p.id, name: p.asana.name, why: own.why }); return; }
    const to = placeBase.has(p) ? placeBase.get(p) + (p.kind === 'rental' ? ' (Rental)' : '') : own.name;
    if (norm(p.asana.name) === norm(to)) return;
    const fix = { gid, propertyId: p.id, from: p.asana.name, to, town: own.town && blank(hoodOf(p)) ? own.town : null, fill: fillOf(p, own), why: null };
    if (p.core && p.core.history) fix.history = true;   // an imported past deal (stage 4): the name alone, no comment
    fixes.push(fix);
  });
  return { fixes, left };
}

/* gids that failed, and the day they did: not tried again until the next day */
const failedOn = new Map();
/* gids skipped (already the rule, or renamed since the snapshot), with the day and the snapshot's
   name: not asked again that day unless the snapshot changes, so a task the sync no longer reads
   isn't fetched every minute and can't crowd out the fixes behind it */
const skippedOn = new Map();
const dayOf = d => { const x = new Date(d); return x.getFullYear() + '-' + (x.getMonth() + 1) + '-' + x.getDate(); };

/* the tasks a person's change of address holds: waiting or working under ten minutes, or done under ten minutes ago. The newest rows only */
async function beingAsked(db, now) {
  const rows = (await db.select('asana_writes', { field: AF.FIELD }, 'task_gid,status,asked_at,done_at', { order: 'asked_at.desc', limit: 100 })) || [];
  const fresh = t => now.getTime() - Date.parse(t) < AF.WAIT_MS;
  return new Set(rows.filter(w => w.status === 'done' ? fresh(w.done_at) : (w.status === 'waiting' || w.status === 'working') && fresh(w.asked_at)).map(w => String(w.task_gid)));
}

/* It runs beside the edits to Asana, every minute, and reads every listing's facts to plan. With nothing to
   fix that read was about 0.9 GB of database traffic a day (2026-12-14), so after a run that finds nothing
   due it rests for QUIET_MS before reading again. */
const QUIET_MS = 15 * 60 * 1000;
let quietUntil = 0;
const wake = () => { quietUntil = 0; };

async function fixNames(o) {
  const cfg = (o && o.cfg) || {}, db = o.db;
  const out = { done: 0, failed: 0, skipped: 0 };
  if (cfg.asanaNameFix !== true || !cfg.asanaToken) return out;
  const now = o.now ? new Date(o.now) : new Date(), today = dayOf(now);
  if (now.getTime() < quietUntil || await NT.holding(db)) return out;
  const call = asanaCall({ token: cfg.asanaToken, fetch: o.fetch, tells: NT.app(db, 'the name fix', { times: cfg.asanaNameFixComment === true ? 2 : 1 }) });
  const props = (await db.select('properties', null, SLIM_COLS, { keep: true })).map(slim);
  const rowOf = new Map(props.filter(p => p && p.asana_gid).map(p => [String(p.asana_gid), p]));
  const plan = planFixes(props, { skip: cfg.nameFixSkip });
  const held = f => { const s = skippedOn.get(f.gid); return s && s.day === today && s.from === norm(f.from); };
  const open = plan.fixes.filter(f => failedOn.get(f.gid) !== today && !held(f));
  const asked = open.length ? await beingAsked(db, now) : new Set();
  const due = open.filter(f => !asked.has(f.gid)).slice(0, PER_RUN);
  if (!due.length && !asked.size) quietUntil = now.getTime() + (o.quietMs == null ? QUIET_MS : o.quietMs);
  const skip = f => { skippedOn.set(f.gid, { day: today, from: norm(f.from) }); out.skipped++; };
  const log = (f, newValue, note) => db.insert('changes', [{ property_id: f.propertyId, field: 'asana name', old_value: f.from,
    new_value: newValue, note, source: 'Helper', at: now.toISOString() }]).catch(() => {});

  for (const f of due) {
    const at = '/tasks/' + encodeURIComponent(f.gid);
    try {
      const task = await call('GET', at + '?opt_fields=' + encodeURIComponent(TASK_FIELDS));
      const live = norm(task.name);
      // already the rule (made on an earlier tick, not yet read by the sync), or renamed since: leave it
      if (live === norm(f.to) || live !== norm(f.from)) { skip(f); continue; }
      const data = { name: f.to };
      let town = null;
      const said = [], left = [];
      const field = findField(task.custom_fields, HOOD);
      if (f.town) {
        if (!field) throw new Error('The Asana task has no ' + HOOD + ' field for ' + f.town + '.');
        if (blank(field.display_value)) { data.custom_fields = { [field.gid]: valueFor(field, f.town) }; town = f.town; }
        else if (fieldKey(field.display_value) !== fieldKey(f.town)) { skip(f); continue; }   // filled since with another town
      } else if (!f.history) {
        // the name carried a town the snapshot's City/Hood already held: if it was cleared since, fill it too
        const row = rowOf.get(f.gid), own = row ? answerOf(row) : null;
        if (own && own.sure && own.town && field && blank(field.display_value)) {
          data.custom_fields = { [field.gid]: valueFor(field, own.town) }; town = own.town;
        }
      }
      // what the job knows, only when the live field is empty; never blocks the rename
      const extra = (label, want, key, f) => {
        if (!want) return;
        if (!f) { left.push(label + ' (the task has no such field)'); return; }
        if (!blank(f.display_value)) return;
        try { data.custom_fields = Object.assign({}, data.custom_fields, { [f.gid]: valueFor(f, want) }); said.push(key + ' set to ' + want); }
        catch (e) { left.push(label + ' (' + String(e.message).slice(0, 120) + ')'); }
      };
      if (!f.history && !town && f.fill && f.fill.hood) extra('City/Hood', f.fill.hood, 'City/Hood', field);
      const r = await lastLook(call, 'PUT', at, { data }, async () => {   // renamed or filled meanwhile: left, like the ones above
        const t = await call('GET', at + '?opt_fields=' + encodeURIComponent(TASK_FIELDS)), h = findField(t.custom_fields, HOOD);
        return norm(t.name) !== live || String((h && h.display_value) || '') !== String((field && field.display_value) || '');
      }).catch(e => { if (!e.notSent && !e.held && !(e.status >= 400 && e.status < 500)) e.maybe = true; throw e; });   // no answer: it may have landed
      if (r.there) { skip(f); continue; }
      out.done++;
      if (o.onSent) { try { o.onSent({ task_gid: f.gid, field: 'name' }); } catch (e) { /* reading it back never fails the rename */ } }
      let note = NOTE;
      if (left.length) note += '; left out: ' + left.join(', ');
      // no comment unless the config says asanaNameFixComment: true: a comment emails every follower of the task, and automatic
      // and bulk Asana work notifies no one. A past deal's rename is always quiet. The changes row records the rename.
      if (!f.history && cfg.asanaNameFixComment === true) {
        const say = (town ? [town + ' moved to City/Hood'] : []).concat(said);
        try {
          await call('POST', at + '/stories', { data: { text: 'Renamed to "' + f.to + '" to match the GVC naming rule' + say.map(s => '; ' + s).join('') + '.' } });
        } catch (e) { note += '; the comment could not be added: ' + e.message; }
      }
      await log(f, f.to, note);
    } catch (e) {
      if (e && e.held) return out;   // stopped at 50 in an hour: it isn't marked failed, and is planned again once Matt starts them
      out.failed++;
      failedOn.set(f.gid, today);
      // written down once: the same reason for the same name is not repeated each day, or each time the app starts
      const why = (e.maybe ? 'Asana did not answer when it was renamed, so it may have the new name: ' : 'Not renamed in Asana: ') + String(e.message).slice(0, 300);
      let last;
      try { last = ((await db.select('changes', { property_id: f.propertyId, field: 'asana name' }, 'old_value,note', { order: 'at.desc', limit: 1 })) || [])[0]; }
      catch (x) { console.log('name fix: a name not changed in Asana couldn\'t be written down, as what was said before couldn\'t be read (' + x.message + ')'); continue; }
      if (!last || last.note !== why || norm(last.old_value) !== norm(f.from)) await log(f, null, why);
    }
  }
  return out;
}

/* ---------------- the dry run: what it would do, for Matt to read ---------------- */

const TEAM = ['Asana', 'legacy', 'DE', 'seed'];

async function dryRun(o) {
  const cfg = o.cfg || {}, db = o.db;
  const date = o.date || new Date().toISOString().slice(0, 10);
  const outDir = o.outDir || path.join(__dirname, '..', 'exports');
  const props = await db.select('properties', null, COLS + ',label');
  const plan = planFixes(props, { skip: cfg.nameFixSkip });
  const fixOf = new Map(plan.fixes.map(f => [f.gid, f]));
  const { nameFlow } = require('./name-flow.js');

  const lines = ['# Asana name fix: dry run ' + date, '',
    'Nothing was written to Asana or the database. ' + plan.fixes.length + ' rename(s), ' + plan.left.length + ' left for Matt'
      + ((cfg.nameFixSkip || []).length ? ', ' + cfg.nameFixSkip.length + ' Matt said no to.' : '.'), '',
    '## Renames', ''];
  if (!plan.fixes.length) lines.push('None.');
  plan.fixes.forEach(f => lines.push('- ' + norm(f.from) + ' → ' + f.to + (f.town ? ' (City/Hood: ' + f.town + ')' : '')
      + (f.fill && f.fill.hood ? ' (City/Hood: ' + f.fill.hood + ')' : '') + ' [' + f.gid + ']'));
  lines.push('', '## Left for Matt', '');
  if (!plan.left.length) lines.push('None.');
  plan.left.forEach(l => lines.push('- ' + norm(l.name) + ': ' + l.why + ' [' + l.gid + ']'));
  lines.push('', '## What the workspace will show after the merge', '');
  let shown = 0;
  props.filter(p => p.asana_gid && p.asana && !blank(p.asana.name)).forEach(p => {
    const f = fixOf.get(String(p.asana_gid));
    const r = nameFlow(p, f ? f.to : p.asana.name);
    if (r.label === p.label && !r.changes.length) return;
    shown++;
    lines.push('- ' + (p.label || '(no label)') + ' → ' + r.label);
    r.changes.forEach(c => {
      const fact = ((p.core || {}).facts || {})[c.field];
      const team = fact && fact.source && TEAM.indexOf(fact.source) === -1;
      lines.push('  - ' + c.field + ': ' + (c.old == null ? '(none)' : c.old) + ' → ' + c.new + (team ? ' (the team\'s value, Asana\'s now replaces it)' : ''));
    });
  });
  if (!shown) lines.push('No label or address changes.');

  fs.mkdirSync(outDir, { recursive: true });
  const reportFile = path.join(outDir, 'asana-name-fix-' + date + '.md');
  fs.writeFileSync(reportFile, lines.join('\n') + '\n');
  return { reportFile, fixes: plan.fixes.length, left: plan.left.length };
}

if (require.main === module) {
  const a = process.argv.slice(2), arg = k => { const i = a.indexOf(k); return i === -1 ? null : a[i + 1]; };
  if (!a.includes('--dry-run')) {
    console.log('Usage: node helper/asana-name-fix.js --dry-run [--out <dir>]   (the fix itself runs inside the helper, when switched on)');
    process.exit(1);
  }
  const cfg = require('./config.js').loadConfig();
  const db = require('./supabase.js').createClient(cfg);
  if (!db.ready()) { console.log('The helper has no database sign-in yet.'); process.exit(1); }
  dryRun({ db, cfg, outDir: arg('--out') || undefined }).then(r => {
    console.log('Dry run: ' + r.fixes + ' rename(s), ' + r.left + ' left for Matt. Report: ' + r.reportFile);
  }, e => { console.log('Dry run failed: ' + e.message); process.exit(1); });
}

module.exports = { planFixes, fixNames, dryRun, norm, wake, slim, QUIET_MS, SLIM_COLS };
