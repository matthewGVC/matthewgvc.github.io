/* ============================================================
   BACKFILL PLAN ASANA: a row's names and fields (rules 1 and 2 of helper/backfill/plan.js).

   Pure. Reads the cached asana_tasks fields only; writes nothing.

     fieldsOf(task)        the task's fields with names spaced and aliased as helper/asana/allow.js
                           keeps them ("📍 Zip Code" is "📍 Zip"); a key that is absent means the
                           task's project has no such field
     isRentalTask(task)    the workspace's own rule (assets/js/asana-map.js, through factsOf): a name
                           ending "(Rental)", Sale/Rent "For Rent" / "Rent", or "For Sale or Rent"
                           with a price under $100,000 (a monthly rent). Deal Side is never looked at
     names({ tasks, newest, market, devHouse, override, hoodOptions }) -> { base, town, ops, questions }
                           rule 1: the newest list-side task's ruleName (or Matt's name, used as
                           written when ruleName is sure of it), " (Rental)" per task, one
                           asana-name per task not already on it; not sure -> a question, no ops.
                           A town the rename would move to an empty City/Hood that isn't one of
                           hoodOptions (City/Hood is a choice field) -> a question, no ops
     fields({ task, town, core, nameOp, de, base, options, hoodOptions, override }) -> { ops, lines, inside, questions }
                           rule 2: City/Hood, County, Zip only when the task has the field and
                           Asana's is empty; Property Type given one of the seven, its other tags
                           (Residential, Resale) kept (decision 17 as Matt read it 11-23)
   ============================================================ */
'use strict';

const N = require('../../assets/js/naming.js');
const MAP = require('../../assets/js/asana-map.js');
const A = require('../../assets/js/address-aliases.js');

const F = { hood: '📍 City/Hood', county: '📍 County', zip: '📍 Zip', type: 'ℹ️ Property Type', side: 'Deal Side',
  saleRent: 'Sale/Rent', link: '🛜 Google Drive Link', state: '📍 State' };
const ALIASES = { '📍 Zip Code': '📍 Zip' };
const SEVEN = ['Co-op', 'Condo', 'Townhouse', 'Single Family Home', 'Land', 'Commercial', 'Multi-family'];
const LABEL = { 'Condo': 'Condo', 'Co-op': 'Co-op', 'Single Family Home': 'Single Family Home', 'Single Family Townhouse': 'Townhouse',
  'Multi Family': 'Multi-family', 'Commercial': 'Commercial' };

const spaced = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const blank = v => v === undefined || v === null || (Array.isArray(v) ? !v.length : spaced(v) === '');
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const short = k => k.replace(/^\S+\s+/, '');   // "📍 County" -> "County"
/* City/Hood is a choice field in Asana: a town it has no choice for can't be written (null or [] = any) */
const hoodTakes = (opts, town) => !opts || !opts.length || opts.some(x => spaced(x).toLowerCase() === spaced(town).toLowerCase());
const noHood = town => "Asana's City/Hood has no " + spaced(town) + ': add it in Asana, then run plan again';

function fieldsOf(task) {
  const out = {}, f = (task && task.fields) || {};
  Object.keys(f).forEach(k => { const n = spaced(k); out[ALIASES[n] || n] = f[k]; });
  return out;
}

function isRentalTask(task) {
  return MAP.factsOf(task || {}).kind === 'rental';
}

function names(o) {
  const out = { base: null, town: '', ops: [], questions: [] };
  const newest = o.newest, ctx = { market: o.market, devHouse: !!o.devHouse };
  let r;
  if (o.override) {
    r = N.ruleName(o.override, Object.assign({}, ctx, { cityHood: spaced(fieldsOf(newest)[F.hood]) || null, rental: N.isRental(o.override) }));
    if (!r.sure) { out.questions.push("Matt's name can't be read: " + r.why); return out; }
    out.base = N.baseName(o.override); out.town = r.town;
  } else {
    r = N.ruleName(newest.name, Object.assign({}, ctx, { cityHood: spaced(fieldsOf(newest)[F.hood]) || null, rental: isRentalTask(newest) }));
    if (!r.sure) { out.questions.push("The name can't be read: " + r.why); return out; }
    out.base = r.base; out.town = r.town;
  }
  const strays = o.override ? [] : o.tasks.filter(t => !A.same(N.baseName(t.name), out.base));
  if (strays.length) {
    out.questions.push("Its tasks name different places: " + o.tasks.map(t => N.baseName(t.name)).join(', '));
    out.base = null; return out;
  }
  o.tasks.forEach(t => {
    const to = out.base + (isRentalTask(t) ? ' (Rental)' : '');
    if (spaced(t.name) === to) return;
    const f = fieldsOf(t);
    out.ops.push({ op: 'asana-name', gid: String(t.gid), from: t.name, to, town: out.town && has(f, F.hood) && blank(f[F.hood]) ? out.town : null });
  });
  if (out.ops.some(x => x.town) && !hoodTakes(o.hoodOptions, out.town)) { out.questions.push(noHood(out.town)); out.ops = []; }
  return out;
}

/* the Elliman listing at the same street and unit: its Property Type, or null */
function ellimanType(de, base) {
  const s = A.splitName(base), unit = A.unitKey(s.unit || (s.house ? 'House ' + s.house : ''));
  for (const row of de || []) {
    const raw = (row && row.raw) || {};
    if (!raw.street || !A.sameStreet(raw.street, s.street) || A.unitKey(raw.unit) !== unit) continue;
    if (LABEL[spaced(raw.propertyLabel)]) return LABEL[spaced(raw.propertyLabel)];
  }
  return null;
}

function fields(o) {
  const out = { ops: [], lines: [], inside: [], questions: [] };
  const t = o.task, f = fieldsOf(t), gid = String(t.gid), core = o.core || {};
  const fill = (key, value) => {
    if (blank(value)) return;
    if (!has(f, key)) { out.inside.push('The task has no ' + short(key) + ' field'); return; }
    if (!blank(f[key])) return;
    if (key === F.hood && !hoodTakes(o.hoodOptions, value)) { out.questions.push(noHood(value)); return; }
    out.ops.push({ op: 'asana-field', gid, field: key, value: spaced(value) });
    out.lines.push(short(key) + ': ' + spaced(value));
  };
  if (!(o.nameOp && o.nameOp.town)) fill(F.hood, o.town);
  fill(F.county, core.county);
  fill(F.zip, /^\d{5}$/.test(spaced(core.zip)) ? core.zip : null);

  // Property Type: one of the seven; other tags such as Residential or Resale stay (decision 17, Matt 11-23)
  if (!has(f, F.type)) { out.inside.push('The task has no Property Type field'); return out; }
  const vals = (Array.isArray(f[F.type]) ? f[F.type] : blank(f[F.type]) ? [] : [f[F.type]]).map(spaced);
  const seven = vals.filter(v => SEVEN.indexOf(v) !== -1);
  let value = null;
  if (o.override) value = spaced(o.override);
  else if (seven.length === 1) return out;
  else value = ellimanType(o.de, o.base);
  if (!value) { out.questions.push('Property Type?'); return out; }
  if (seven.length === 1 && seven[0] === value) return out;
  if (o.options && o.options.indexOf(value) === -1) {
    out.questions.push("Asana's Property Type has no " + value + ': add it in Asana, then run plan again');
    return out;
  }
  out.ops.push({ op: 'asana-field', gid, field: F.type, value });
  out.lines.push('Property Type: ' + value);
  return out;
}

module.exports = { F, SEVEN, fieldsOf, isRentalTask, names, fields, ellimanType, spaced, blank, has };
