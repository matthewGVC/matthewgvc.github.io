/* ============================================================
   ASANA BACKFILL — what the stage-3 backfill run may write in Asana, and how undo puts it back.
   The third of the three files that change Asana (with asana-write.js and asana-name-fix.js;
   scripts/test-asana-allow.js lists exactly these). helper/backfill/ and helper/backfill.js reach
   Asana only through asanaCaller here.

   What it may write, and nothing else (Global Constraints): a task's name; an empty 📍 City/Hood,
   📍 County or 📍 Zip; ℹ️ Property Type given one of the seven types (its other
   tags, such as Residential or Resale, kept); no comment from a run
   (Asana emails every follower for each; Matt, 12-02: a call sends none unless it passes story true, and
   helper/backfill/run.js never does); a development project's description gaining
   its address as a first line. Never a price, commission, contract field, date, person or client name.

     asanaCaller(cfg, fetch) -> call(method, path, body)   asanaCall with the helper's token
     readPropertyTypeOptions(call, gid) -> [name]          the enabled option names of the task's
                                                           Property Type field (found by its spaced name)
     readHoodOptions(call, gid) -> [name]                  the same for its City/Hood field ([] when it isn't a choice field)
     applyAsana(op, { call, story, check }) -> { done, why?, before?, after?, filled? }
         check: async (task, field) => why not, or null (asana-field only; helper/zip-fill.js). Run on the task just read (its name,
         projects and completion are asked for too), once the field is found and empty and before anything is sent. A reason: nothing is written
         story: a comment is sent only when story is true; the default is quiet (Asana emails every follower)
         asana-name             GET; already op.to: skipped; any other name than op.from: failed
                                ({ failed: true }, so the row stops before its Drive ops); PUT the name (and an
                                empty City/Hood with op.town); one story 'Renamed to "<to>" to match
                                the GVC naming rule' (+ "; <town> moved to City/Hood").
                                before { gid, name, cityHood }, after { name, cityHood }
         asana-field            GET the task's fields; the field found by its spaced, aliased name
                                (never the exact name); missing -> { done: false, why: 'The task has
                                no <field> field' }; written only while empty (Property Type: its one
                                type among the seven becomes op.value, its other tags stay; skipped when
                                that is already so). before { gid, field, value } (Property Type: its
                                old option names), after { value } (Property Type: the names written). Only City/Hood, County, Zip
                                and Property Type are ever written: any other field is refused. The story "Filled <field>
                                (<value>) for the GVC review." is sent here only when story is true.
         asana-project-address  GET html_notes; when the first line isn't the address, PUT html_notes
                                with the address as the first line. before { projectGid, html_notes },
                                after { html_notes }
     fieldStory(call, gid, filled) -> one story for the fields filled on a task
     undoAsana(op, before, { call, after, check }) -> { done, why? }   the live value must still be `after` (a zip as five digits, so
                                7701 is 07701; a project: its first line), else throws 'Changed since the run'. `check` as above. A Property Type tag
                                already on the task is written by its own gid (a retired option stays). A cleared
                                field or empty Property Type goes as null directly, never through valueFor.
   ============================================================ */
'use strict';

const { asanaCall, lastLook, valueFor } = require('./asana-write.js');
const { ALIASES, spaced } = require('./asana/allow.js');
const { zip5 } = require('../assets/js/match-check.js');

const HOOD = '📍 City/Hood', TYPE = 'ℹ️ Property Type', ZIP = '📍 Zip';
const WRITABLE = [HOOD, '📍 County', ZIP, TYPE];   // compared through allow.js's aliases: "📍 Zip Code" is "📍 Zip"
const FIELD_OPTS = 'name,custom_fields.name,custom_fields.type,custom_fields.resource_subtype,custom_fields.enum_options.name,'
  + 'custom_fields.enum_options.enabled,custom_fields.display_value,custom_fields.enum_value.name,custom_fields.multi_enum_values.name,custom_fields.multi_enum_values.gid';
const CHECK_OPTS = FIELD_OPTS + ',completed,memberships.project.gid';   // what a check looks at besides the field
const CHANGED = 'Changed since the run';
const SEVEN = ['Co-op', 'Condo', 'Townhouse', 'Single Family Home', 'Land', 'Commercial', 'Multi-family'];   // helper/backfill/plan-asana.js SEVEN
const sameSet = (a, b) => JSON.stringify((a || []).slice().sort()) === JSON.stringify((b || []).slice().sort());

const one = n => ALIASES[spaced(n)] || spaced(n);
const blank = v => v === undefined || v === null || (Array.isArray(v) ? !v.length : spaced(v) === '');
const taskPath = gid => '/tasks/' + encodeURIComponent(gid);
const fieldOf = (task, name) => ((task && task.custom_fields) || []).find(f => one(f.name) === one(name)) || null;
const short = k => spaced(k).replace(/^\S+\s+/, '');

function asanaCaller(cfg, fetch) {
  if (!cfg || !cfg.asanaToken) throw new Error('No Asana token yet: add asanaToken to the helper\'s config.');
  return asanaCall({ token: cfg.asanaToken, fetch });
}

async function readFieldOptions(call, gid, name) {
  const task = await call('GET', taskPath(gid) + '?opt_fields=' + encodeURIComponent('custom_fields.name,custom_fields.enum_options.name,custom_fields.enum_options.enabled'));
  const f = fieldOf(task, name);
  if (!f) return [];
  return (f.enum_options || []).filter(o => o.enabled !== false).map(o => spaced(o.name));
}
const readPropertyTypeOptions = (call, gid) => readFieldOptions(call, gid, TYPE);
const readHoodOptions = (call, gid) => readFieldOptions(call, gid, HOOD);

/* a field's value as names: a list for an enum or multi_enum (Property Type), else the shown text or null */
function namesOf(f) {
  if (Array.isArray(f.multi_enum_values)) return f.multi_enum_values.map(v => spaced(v.name));
  if (f.enum_value && f.enum_value.name) return [spaced(f.enum_value.name)];
  return blank(f.display_value) ? [] : [spaced(f.display_value)];
}
const shown = f => blank(f && f.display_value) ? null : spaced(f.display_value);
/* Property Type names as option gids: a tag already on the task keeps its own gid, so a retired
   (disabled) option such as Apartment stays; any other name must be an enabled option */
function typeGids(f, names) {
  const cur = f.multi_enum_values || [];
  return names.map(n => {
    const v = cur.find(x => x && x.gid && spaced(x.name).toLowerCase() === spaced(n).toLowerCase());
    return v ? v.gid : valueFor(f, [n])[0];
  });
}
const isType = name => one(name) === one(TYPE);

async function fieldStory(call, gid, filled) {
  if (!filled || !filled.length) return;
  await call('POST', taskPath(gid) + '/stories', { data: { text: filled.map(x => 'Filled ' + x + ' for the GVC review.').join(' ') } });
}

/* one write, only while what it was based on still stands: `pick` gives that from the task or project (asana-write.js lastLook). Changed meanwhile: it stops */
async function putUnchanged(call, path, read, pick, data) {
  const was = JSON.stringify(pick(read.was));
  await lastLook(call, 'PUT', path, { data }, async () => { if (JSON.stringify(pick(await call('GET', path + '?opt_fields=' + encodeURIComponent(read.opts)))) !== was) throw new Error(CHANGED); });
}
const nameAndHood = t => [t && t.name, shown(fieldOf(t, HOOD))];
const fieldNow = name => t => { const f = fieldOf(t, name); return f ? namesOf(f) : null; };

/* ---------------- apply ---------------- */

async function applyName(op, call, story) {
  const task = await call('GET', taskPath(op.gid) + '?opt_fields=' + encodeURIComponent(FIELD_OPTS));
  const live = spaced(task.name);
  if (live === spaced(op.to)) return { done: false, why: 'Already the name' };
  if (live !== spaced(op.from)) return { done: false, failed: true, why: 'The name changed in Asana since the plan; run plan again' };
  const hood = fieldOf(task, HOOD);
  const data = { name: op.to };
  let town = null;
  if (op.town && hood && blank(hood.display_value)) { data.custom_fields = { [hood.gid]: valueFor(hood, op.town) }; town = op.town; }
  await putUnchanged(call, taskPath(op.gid), { was: task, opts: FIELD_OPTS }, nameAndHood, data);
  const before = { gid: String(op.gid), name: task.name, cityHood: shown(hood) };
  const after = { name: op.to, cityHood: town || shown(hood) };
  let why;
  if (story === true) {
    try { await call('POST', taskPath(op.gid) + '/stories', { data: { text: 'Renamed to "' + op.to + '" to match the GVC naming rule' + (town ? '; ' + town + ' moved to City/Hood' : '') + '.' } }); }
    catch (e) { why = 'The comment could not be added: ' + e.message; }
  }
  return { done: true, before, after, why };
}

/* the backfill writes only these fields, whatever an op asks */
function mayWrite(field) {
  if (WRITABLE.indexOf(one(field)) === -1) throw new Error("The backfill doesn't write Asana's " + spaced(field) + '.');
}

async function applyField(op, call, story, check) {
  mayWrite(op.field);
  const task = await call('GET', taskPath(op.gid) + '?opt_fields=' + encodeURIComponent(CHECK_OPTS));
  const f = fieldOf(task, op.field);
  if (!f) return { done: false, why: 'The task has no ' + short(op.field) + ' field' };
  const before = { gid: String(op.gid), field: op.field };
  let after;
  if (isType(op.field)) {
    const now = namesOf(f), want = spaced(op.value);
    const types = now.filter(v => SEVEN.indexOf(v) !== -1);
    if (types.length === 1 && types[0] === want) return { done: false, why: 'Already ' + want };
    before.value = now;
    after = { value: now.filter(v => SEVEN.indexOf(v) === -1).concat([want]) };
  } else {
    if (!blank(f.display_value)) return { done: false, why: short(op.field) + ' is already filled' };
    before.value = null;
    after = { value: spaced(op.value) };
  }
  const no = check ? await check(task, f) : null;
  if (no) return { done: false, why: no };
  await putUnchanged(call, taskPath(op.gid), { was: task, opts: CHECK_OPTS }, fieldNow(op.field), { custom_fields: { [f.gid]: isType(op.field) ? typeGids(f, after.value) : valueFor(f, op.value) } });
  const filled = short(op.field) + ' (' + spaced(op.value) + ')';
  let why;
  if (story === true) { try { await fieldStory(call, op.gid, [filled]); } catch (e) { why = 'The comment could not be added: ' + e.message; } }
  return { done: true, before, after, filled, why };
}

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unesc = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const inside = html => String(html || '').replace(/^\s*<body>/i, '').replace(/<\/body>\s*$/i, '');
const firstLine = html => spaced(unesc(inside(html).split('\n')[0].replace(/<[^>]*>/g, '')));

async function applyProject(op, call) {
  const p = await call('GET', '/projects/' + encodeURIComponent(op.projectGid) + '?opt_fields=html_notes');
  const old = (p && p.html_notes) || '';
  if (firstLine(old) === spaced(op.address)) return { done: false, why: 'The address is already its first line' };
  const html = '<body>' + esc(op.address) + '\n' + inside(old) + '</body>';
  await putUnchanged(call, '/projects/' + encodeURIComponent(op.projectGid), { was: p, opts: 'html_notes' }, x => (x && x.html_notes) || '', { html_notes: html });
  return { done: true, before: { projectGid: String(op.projectGid), html_notes: old }, after: { html_notes: html } };
}

async function applyAsana(op, o) {
  const call = o.call;
  if (op.op === 'asana-name') return applyName(op, call, o.story);
  if (op.op === 'asana-field') return applyField(op, call, o.story, o.check);
  if (op.op === 'asana-project-address') return applyProject(op, call);
  throw new Error('Not an Asana operation: ' + op.op);
}

/* ---------------- undo ---------------- */

async function undoAsana(op, before, o) {
  const call = o.call, after = o.after || {};
  before = before || {};
  if (op.op === 'asana-name') {
    const gid = op.gid || before.gid;
    const task = await call('GET', taskPath(gid) + '?opt_fields=' + encodeURIComponent(FIELD_OPTS));
    if (spaced(task.name) !== spaced(after.name)) throw new Error(CHANGED);
    const data = { name: before.name };
    const hood = fieldOf(task, HOOD);
    if (blank(before.cityHood) && !blank(after.cityHood) && hood) {
      if (shown(hood) !== spaced(after.cityHood)) throw new Error(CHANGED);
      data.custom_fields = { [hood.gid]: null };
    }
    await putUnchanged(call, taskPath(gid), { was: task, opts: FIELD_OPTS }, nameAndHood, data);
    return { done: true };
  }
  if (op.op === 'asana-field') {
    const gid = op.gid || before.gid, name = op.field || before.field;
    mayWrite(name);
    const task = await call('GET', taskPath(gid) + '?opt_fields=' + encodeURIComponent(CHECK_OPTS));
    const f = fieldOf(task, name);
    if (!f) throw new Error('The task has no ' + short(name) + ' field');
    let value;
    if (isType(name)) {
      if (!sameSet(namesOf(f), after.value)) throw new Error(CHANGED);
      value = blank(before.value) ? null : typeGids(f, before.value);
    } else {
      const same = shown(f) === spaced(after.value) || (one(name) === ZIP && !!zip5(shown(f)) && zip5(shown(f)) === zip5(after.value));
      if (!same) throw new Error(CHANGED);
      value = null;
    }
    const no = o.check ? await o.check(task, f) : null;
    if (no) return { done: false, why: no };
    await putUnchanged(call, taskPath(gid), { was: task, opts: CHECK_OPTS }, fieldNow(name), { custom_fields: { [f.gid]: value } });
    return { done: true };
  }
  if (op.op === 'asana-project-address') {
    const gid = op.projectGid || before.projectGid;
    const p = await call('GET', '/projects/' + encodeURIComponent(gid) + '?opt_fields=html_notes');
    if (firstLine(p && p.html_notes) !== firstLine(after.html_notes)) throw new Error(CHANGED);
    await putUnchanged(call, '/projects/' + encodeURIComponent(gid), { was: p, opts: 'html_notes' }, x => (x && x.html_notes) || '', { html_notes: before.html_notes || '<body></body>' });
    return { done: true };
  }
  throw new Error('Not an Asana operation: ' + op.op);
}

module.exports = { asanaCaller, readPropertyTypeOptions, readHoodOptions, applyAsana, undoAsana, fieldStory, firstLine, CHANGED };
