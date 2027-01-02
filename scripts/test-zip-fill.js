/* ============================================================
   The zip fill (helper/zip-fill.js; R10): which zip, and the careful runner around the write.
     node scripts/test-zip-fill.js
   Asana and the database are made-up stand-ins, and the folders are this test's own: nothing leaves this PC.
   Every address, zip and id is made up, except the test listing's own two.
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-zip-fill-'));
process.env.GVC_HELPER_HOME = ROOT;
const Z = require('../helper/zip-fill.js');
const FP = require('../helper/fix-prove.js');
let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  if (!ok) console.log('  FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got));
}
const copy = x => JSON.parse(JSON.stringify(x));
const LIST = { NYC: '1209188026968555', NJ: '1209188026968552', FL: '1209188026968549' };
const ZIP = '📍 Zip', DEV = '🏗️TJ New Dev', ACTIVE = '🟢  Active';

/* ---------- 1. which zip (pure) ---------- */
let n = 0;
/* a listing. o: { de, link, typed, facts, zip, asana (the Zip in Asana; absent: no field), noField, city, borough, place, ... } */
function row(o) {
  o = o || {}; n++;
  const id = o.id || 'p' + n, gid = o.gid === undefined ? String(9000 + n) : o.gid, market = o.market || 'NJ', address = o.address || (n + ' Sample Rd'), unit = o.unit || '';
  const by = Object.assign({}, o.facts || {}, o.typed ? { Matt: o.typed } : {}), city = o.city === undefined ? (market === 'NYC' ? 'New York' : 'Oakton') : o.city;
  return { id, version: 1, asana_gid: gid, dev_project_id: o.dev || null, market, side: o.side || 'sell', stage: o.stage || 'Live', place_id: o.place || 'pl-' + id, label: address + (unit ? ' - ' + unit : ''),
    core: Object.assign({ address, unit, city, borough: o.borough || null, listingUrl: o.typedLink || null }, o.zip ? { zip: o.zip } : {}, Object.keys(by).length ? { facts: { zip: { value: by.Matt || Object.values(by)[0], source: Object.keys(by)[0], bySource: by } } } : {}),
    de: o.de || o.link ? { zip: o.de || null, listingUrl: o.link || null } : null,
    asana: gid ? { gid, name: o.name || address + (unit ? ' - ' + unit : ''), projectGid: o.project || LIST[market], section: o.section || ACTIVE, completed: !!o.completed, gone: o.gone || undefined, fields: Object.assign({ 'Listing Status': 'Active' }, o.noField ? {} : { [ZIP]: o.asana === undefined ? null : o.asana }) } : null };
}
const planOf = (props, places, sent, past) => Z.planZips(Object.assign({ props, places: places || [], listings: LIST, sent: new Set(sent || []) }, past));
const fillOf = (props, places) => { const p = planOf(props, places), e = p.fill.find(x => x.id === props[0].id); return e ? [e.zip, e.source] : (p.person.find(x => x.id === props[0].id) || {}).kind || null; };
const url = z => 'https://www.elliman.com/new-york-city/1-sample-st-new-york-ny-' + z + '/900001';

check('Elliman\'s own zip', fillOf([row({ de: '07701' })]), ['07701', 1]);
check('Elliman\'s zip from the end of its link', fillOf([row({ market: 'NYC', link: url('10021') })]), ['10021', 1]);
check('Elliman\'s zip keeps its first zero, even as a number', fillOf([row({ de: 7701 })]), ['07701', 1]);
check('a zip with a digit too many or too few is no zip', ['100210', '1002', '1002-1'].map(z => fillOf([row({ market: 'NYC', typed: z })])), [null, 'state', null]);
check('a link someone typed is no source', fillOf([row({ market: 'NYC', typedLink: url('10021') })]), null);
check('a person\'s zip', fillOf([row({ typed: '33483', market: 'FL' })]), ['33483', 2]);
check('a zip from a form, a document or the old sheets is no source', ['Form', 'Doc', 'Legacy'].map(s => fillOf([row({ facts: { [s]: '07701' } })])), [null, null, null]);
check('the shown zip alone is no source', fillOf([row({ zip: '07701' })]), null);
check('Elliman and a person agree', fillOf([row({ de: '07701', typed: '07701' })]), ['07701', 1]);
check('Elliman and a person disagree: a person looks', fillOf([row({ de: '07701', typed: '07702' })]), 'disagree');
check('a zip of another state: a person looks', [fillOf([row({ de: '10021' })]), fillOf([row({ market: 'NYC', de: '10501' })]), fillOf([row({ market: 'FL', de: '07701' })])], ['state', 'state', 'state']);
check('New York takes 100 to 104 and 110 to 116', ['10021', '10451', '11101', '11694'].map(z => fillOf([row({ market: 'NYC', city: 'Queens', de: z })])[0]), ['10021', '10451', '11101', '11694']);

/* a task that once held a zip and is blank now: a person may have cleared it */
{
  const kind = (o, past, id) => { const r0 = row(Object.assign({ typed: '07701' }, o)), p = planOf([r0], [], [], past(r0)); return p.fill.length ? 'fill' : p.person[0].kind; };
  const wrote = x => r0 => ({ writes: [Object.assign({ task_gid: r0.asana_gid, field: 'zip', value: '07701', status: 'done' }, x)] }), log = x => r0 => ({ changes: [Object.assign({ property_id: r0.id, field: 'zip', source: 'Asana', old_value: null, new_value: '07701', note: null }, x)] });
  check('a zip the workspace sent to this task before, from the page or from the Errors form', [kind({}, wrote({})), kind({}, wrote({ field: 'fix', value: { zip: { from: null, to: '07701' } } })), kind({}, wrote({ field: 'fix', value: { zip: { from: '07702', to: '07701' } }, status: 'failed', seen: { zip: '07703' } })), kind({}, wrote({ status: 'failed', seen: { v: '07703' } }))], ['held', 'held', 'held', 'held']);
  check('not one that failed, one still waiting, another task\'s, or an edit of the dates', [wrote({ status: 'failed' }), wrote({ status: 'waiting' }), wrote({ task_gid: '1' }), wrote({ field: 'fix', value: { closedOn: { from: null, to: '2026-12-01' } } })].map(f => kind({}, f)), ['fill', 'fill', 'fill', 'fill']);
  check('a zip the sync once brought in from Asana', kind({}, log({})), 'held');
  check('not one copied from the earlier deal at the place, one cleared, or another listing\'s', [log({ note: 'From the earlier deal at this place' }), log({ new_value: null }), log({ property_id: 'other' })].map(f => kind({}, f)), ['fill', 'fill', 'fill']);
  check('the listing\'s own record of what Asana said, when the sync had nothing to change', [kind({ facts: { Asana: '07701' } }, () => ({})), kind({ facts: { Asana: '07701' } }, log({ note: 'From the earlier deal at this place' }))], ['held', 'fill']);
}

/* does Asana hold what the workspace sent? */
{
  const R = require('../helper/roster.js'), ini = R.rosterInitials(), a = Object.keys(ini).filter(k => ini[k]).slice(0, 2), h = (k, now, v) => Z.holdsIt({ k, v }, now);
  check('the agents as their initials', [h('agentIds', a[0], [ini[a[0]]]), h('agentIds', a[1], [ini[a[0]]]), h('agentIds', null, [ini[a[0]]])], [true, false, false]);
  check('a number, a day, a zip that lost its zero, a cleared day, plain words', [h('lotSize', 0.25, '0.25'), h('lotSize', 0.5, '0.25'), h('contractOn', '2026-12-20', '2026-12-20'), h('zip', 7701, '07701'), h('contractOn', null, null), h('contractOn', '2026-12-20', null), h('county', 'Sample  County', 'Sample County'), h('county', 'Other', 'Sample County')], [true, false, true, true, true, false, true, false]);
}

/* another listing of the same home */
const home = o => row(Object.assign({ place: 'H1' }, o));
check('another listing of the same home, Elliman\'s or typed', [fillOf([home({}), home({ de: '07701', stage: 'Sold' })]), fillOf([home({}), home({ typed: '07701', stage: 'Sold' })])], [['07701', 3], ['07701', 3]]);
check('its zip from any other source does not count', fillOf([home({}), home({ zip: '07701', facts: { Asana: '07701', Form: '07701' } })]), null);
check('a town missing on either: no', [fillOf([home({ city: null }), home({ de: '07701' })]), fillOf([home({}), home({ de: '07701', city: '' })])], [null, null]);
check('another town: no', fillOf([home({}), home({ de: '07701', city: 'Elmwood' })]), null);
check('a purchase, a gone, a [Duplicate] or the test listing is no source', [{ side: 'buy' }, { gone: '2026-12-01' }, { name: '1 Sample Rd [Duplicate]' }, { gid: FP.TASK }].map(o => fillOf([home({}), home(Object.assign({ de: '07701' }, o))])), [null, null, null, null]);
check('its own zip and the home\'s other one disagree', fillOf([home({ typed: '07702' }), home({ de: '07701' })]), 'disagree');

/* New York: other units of the building */
const B = ['a', 'b', 'c', 'd'].map(id => ({ id, building_id: 'B1' }));
const apt = (place, unit, o) => row(Object.assign({ market: 'NYC', place, unit, address: '10 Sample St' }, o));
check('one other unit without Elliman: not enough', fillOf([apt('a', '1A'), apt('b', '2A', { typed: '10021' })], B), null);
check('one other unit with Elliman\'s: enough', fillOf([apt('a', '1A'), apt('b', '2A', { de: '10021' })], B), ['10021', 4]);
check('two different units that agree', fillOf([apt('a', '1A'), apt('b', '2A', { typed: '10021' }), apt('c', '3A', { typed: '10021' })], B), ['10021', 4]);
check('two listings of one unit are one unit', [fillOf([apt('a', '1A'), apt('b', '2A', { typed: '10021' }), apt('b', '2A', { typed: '10021', stage: 'Sold' })], B), fillOf([apt('a', '1A'), apt('b', '2A', { typed: '10021' }), apt('c', 'Apt 2A', { typed: '10021' })], B)], [null, null]);
check('this very unit under another place, or a listing with no unit, is not another unit', ['1A', ''].map(u => fillOf([apt('a', '1A'), apt('b', u, { de: '10021' })], B)), [null, null]);
check('units that disagree: a person looks', fillOf([apt('a', '1A'), apt('b', '2A', { de: '10021' }), apt('c', '3A', { typed: '10022' })], B), 'disagree');
check('another building is no help', fillOf([apt('a', '1A'), apt('z', '2A', { de: '10021' })], B.concat({ id: 'z', building_id: 'B2' })), null);
check('a building outside New York is never used', fillOf([row({ place: 'a', unit: '1A' }), row({ place: 'b', unit: '2A', de: '07701' })], B), null);
check('Astoria is Queens, by its borough or its town', [fillOf([apt('a', '1A', { city: 'Astoria' }), apt('b', '2A', { de: '11101', city: 'Long Island City' })], B), fillOf([apt('a', '1A', { city: 'Astoria' }), apt('b', '2A', { de: '11101', borough: 'Queens' })], B)], [['11101', 4], ['11101', 4]]);
check('another borough, a town not on the list, or none: no', ['Brooklyn', 'Sampleville', null].map(city => fillOf([apt('a', '1A', { city }), apt('b', '2A', { de: '11101', city: 'Queens' })], B)), [null, null, null]);
{
  const odd = row({ market: 'NYC', city: 'New York', de: '11201' });
  check('an Elliman "New York" zip outside 100 to 102: what rests on "New York" goes to a person', fillOf([apt('a', '1A'), apt('b', '2A', { de: '10021' }), odd], B), 'newyork');
  check('but not a listing with its own zip, nor one resting on a borough', [fillOf([apt('a', '1A', { de: '10021' }), odd], B), fillOf([apt('a', '1A', { borough: 'Manhattan' }), apt('b', '2A', { de: '10021', borough: 'Manhattan' }), odd], B)], [['10021', 1], ['10021', 4]]);
  const p = planOf([odd, row({ market: 'NYC', city: 'Sampleville' })]);
  check('the plan names every New York town, and the odd zip', [p.cities, p.newYorkBad.map(x => x.zip)], [{ 'New York': { listings: 1, borough: 'manhattan' }, Sampleville: { listings: 1, borough: null } }, ['11201']]);
}

/* who is in it, and which group */
{
  const home1 = row({ de: '07701', stage: 'Prep', section: DEV, dev: 'dev-1' });
  const p = planOf([home1, row({ de: '07701', stage: 'Sold' }), row({ de: '07701', stage: 'Sold', completed: true }), row({ de: '07701', completed: true })]);
  check('a home still under its development is open; closed; a completed task is completed whatever its stage', p.fill.map(e => e.group), ['open', 'closed', 'completed', 'completed']);
  const left = planOf([row({ de: '07701', side: 'buy' }), row({ de: '07701', gone: '2026-12-01' }), row({ de: '07701', name: '9 Sample Rd [Duplicate]' }), row({ de: '07701', gid: null }), row({ de: '07701', project: '1200000000000001' }),
    row({ de: '07701', stage: 'Pitch' }), row({ de: '07701', stage: 'Archived' }), row({ de: '10021', market: 'NYC', gid: FP.TASK })]);
  check('left out: a purchase, gone, [Duplicate], no task, another project (the pipeline, a development), a pitch, archived, the test listing', [left.fill.length, Object.values(left.left).reduce((a, b) => a + b, 0)], [0, 8]);
  const relinked = row({ de: '07701' }); relinked.asana.gid = '1'; check('left out: linked to another task since Asana was read', planOf([relinked]).fill.length, 0);
  const q = planOf([row({ de: '07701', asana: '07701' }), row({ de: '07701', asana: '7701' }), row({ de: '07701', asana: '07702' }), row({ de: '07701', noField: true }), row({}), row({ de: '07701', name: '77 Elsewhere Ave' })]);
  check('filled, differing, no field, no source, a name that is another address', [q.fill.length, q.filled.length, q.differing.map(e => [e.asana, e.zip]), q.noField.length, q.noSource.length, q.person.map(e => e.kind)], [0, 2, [['07702', '07701']], 1, 1, ['address']]);
  const old = row({ de: '07701' }); old.asana.fields = { '📍 Zip Code': null }; check('the field by its other name', planOf([old]).fill.length, 1);
  const s = row({ de: '07701' }); check('a pair ever sent is not planned again', planOf([s], [], [s.asana_gid + '|07701']).person.map(e => e.kind), ['sent']);
  const flat = { id: 'x', version: 3, asana_gid: '5', market: 'NJ', side: 'sell', stage: 'Live', place_id: 'q', label: '5 Sample Rd', address: '5 Sample Rd', city: 'Oakton', f_zip: null, de_zip: '07701', a_gid: '5', a_name: '5 Sample Rd', a_project: LIST.NJ, a_completed: false, a_fields: { [ZIP]: null } };
  check('a row read by its parts plans the same', planOf([flat]).fill.map(e => [e.zip, e.group]), [['07701', 'open']]);
}

/* ---------- the stand-ins ---------- */
/* Asana's Zip is a dropdown. The stand-in answers as Asana does: only the parts a read asks for, a choice written by its own number, and a 400 for a
   choice it has not got or has switched off. o: { kind: 'text' (the field as text everywhere), types: { project: type }, taskType, onPut(task, zip), ... }; w.options is its list */
const LISTED = ['07701', '07702', '07703', '07704', '07705', '07706', '07709', '07711', '07712', '07713', '07799', '10001', '10002', '10003', '10021', '10022', '10077', '10078', '10099', '10451', '11101', '33483'];
const RETIRED = '07789', UNLISTED = '07788';
const pick = (x, keys) => { const out = { gid: x.gid }; keys.forEach(k => { const [a, b] = [k.split('.')[0], k.split('.').slice(1).join('.')], v = x[a];
  if (v === undefined) return; if (!b || v === null) { out[a] = v; return; }
  if (Array.isArray(v)) out[a] = v.map((y, i) => Object.assign((out[a] || [])[i] || {}, pick(y, [b]))); else out[a] = Object.assign(out[a] || {}, pick(v, [b])); }); return copy(out); };
const asked = (p, pre) => decodeURIComponent((/opt_fields=([^&]*)/.exec(p) || [])[1] || '').split(',').filter(k => k.indexOf(pre) === 0).map(k => k.slice(pre.length));
function world(rows, o) {
  o = o || {};
  const w = { dir: fs.mkdtempSync(path.join(ROOT, 'out-')), home: fs.mkdtempSync(path.join(ROOT, 'home-')), rows, changes: [], writes: [], past: [], t: Date.parse('2026-12-22T15:00:00Z'), calls: [], puts: [], raw: [], said: [], up: false, o };
  const kind = o.taskType || o.kind || 'enum';
  w.options = LISTED.map(z => ({ gid: 'z' + z, name: z, enabled: true })).concat({ gid: 'z' + RETIRED, name: RETIRED, enabled: false });
  const hold = (f, v) => { f.display_value = v; if (kind === 'enum') f.enum_value = v === null ? null : { gid: 'z' + v, name: v }; else f.text_value = v; };
  let made = 0;
  const story = (t, sub, who, field, text) => t.stories.push({ gid: 's' + made++, text, type: sub === 'comment_added' ? 'comment' : 'system', resource_subtype: sub, created_at: new Date(w.t - (w.o.skew || 0)).toISOString(), created_by: who ? { gid: who, resource_type: 'user' } : null, custom_field: field ? { name: field } : undefined });
  w.story = story;
  w.tasks = {};
  rows.filter(r => r.asana_gid).forEach(r => {
    const z = r.asana.fields[ZIP];
    w.tasks[r.asana_gid] = { gid: r.asana_gid, name: r.asana.name, completed: r.asana.completed, due_on: null, assignee: { gid: 'u1', name: 'Pat' }, followers: [{ gid: 'u1', name: 'Pat' }],
      memberships: [{ project: { gid: r.asana.projectGid, name: '📋 Listings' }, section: { gid: 'sec1', name: r.asana.section } }], subtasks: [], stories: [],
      custom_fields: [{ gid: 'cfS', name: 'Listing Status', resource_subtype: 'enum', enum_value: { gid: 'e1', name: 'Active' }, enum_options: [{ gid: 'e1', name: 'Active', enabled: true }] },
        { gid: 'cfN', name: o.noteName || 'Note', resource_subtype: 'text', text_value: 'kept', display_value: 'kept' }, Object.assign({ gid: 'cfZ', name: '📍 Zip Code', resource_subtype: kind }, kind === 'enum' ? { enum_options: w.options } : {})] };
    hold(w.tasks[r.asana_gid].custom_fields[2], z);
  });
  w.zip = gid => w.tasks[gid].custom_fields[2].display_value;
  /* Asana folds: when the account that made the newest Zip story changes the zip again soon, a change back takes that story away and leaves none, and any other
     change is told in one line: the same story rewritten, or ('merge') a new one in its place. o.fold false: a story for every change */
  const last = {};
  w.setZip = (gid, v, who) => {
    const t = w.tasks[gid], f = t.custom_fields[2], was = f.display_value; hold(f, v); if (!who) return;
    const l = last[gid], i = l ? t.stories.indexOf(l.s) : -1, soon = o.fold !== false && i !== -1 && l.who === who && w.t - l.t < 9e5;
    const from = soon ? l.from : was, text = 'changed 📍 Zip Code from ' + from + ' to ' + v;
    if (soon && from === v) { t.stories.splice(i, 1); delete last[gid]; return; }
    if (soon && o.fold !== 'merge') { l.s.text = text; l.t = w.t; return; }
    if (soon) t.stories.splice(i, 1);
    story(t, kind + '_custom_field_changed', who, '📍 Zip Code', text); last[gid] = { s: t.stories[t.stories.length - 1], who, from, t: w.t };
  };
  w.call = async (method, p, body) => {
    const bare = p.split('?')[0]; w.calls.push(method + ' ' + bare);
    if (o.onCall) await o.onCall(method, bare, w);
    if (bare === '/users/me') return { gid: 'app', name: 'The app' };
    let m = /^\/projects\/(\d+)\/(custom_field_settings|sections)$/.exec(bare);
    if (m && method === 'GET') return m[2] === 'sections' ? [] : [{ custom_field: pick({ gid: 'cfZ', name: '📍 Zip Code', resource_subtype: (o.types || {})[m[1]] || o.kind || 'enum', enum_options: w.options }, asked(p, 'custom_field.')) }];
    m = /^\/tasks\/(\d+)(\/subtasks|\/stories)?$/.exec(bare);
    const t = m && w.tasks[m[1]];
    if (m && !t) throw Object.assign(new Error('The Asana task is gone'), { status: 404 });
    if (method === 'GET') return copy(m[2] === '/subtasks' ? t.subtasks : m[2] === '/stories' ? t.stories.map(s => pick(s, asked(p, ''))) : Object.assign({}, t, { custom_fields: t.custom_fields.map(f => pick(f, asked(p, 'custom_fields.'))) }));
    if (method === 'PUT' && !m[2] && Object.keys(body.data).join() === 'custom_fields' && Object.keys(body.data.custom_fields).join() === 'cfZ') {
      const sent = body.data.custom_fields.cfZ, had = kind !== 'enum' || sent === null ? null : w.options.find(x => x.gid === sent), v = kind === 'enum' && had ? had.name : sent; w.raw.push(sent); w.puts.push([t.gid, v]);
      if (kind === 'enum' && sent !== null && !(had && had.enabled)) throw Object.assign(new Error('Asana answered 400'), { status: 400 });
      const land = () => { w.setZip(t.gid, v, 'app'); if (o.onPut) o.onPut(t, v, w); };
      if (o.failPut) { const f = o.failPut(w.puts.length); if (f) { if (f.lands) land(); throw f.error; } }
      if (!o.deaf) land();
      return {};
    }
    throw new Error('not a call this may make: ' + method + ' ' + p);
  };
  w.taken = []; w.db = {
    rpc: async (f, a) => { if (w.away) throw new Error('away'); if (w.stopped) return { ok: false, stopped: true }; w.taken.push(a.p_n); return { ok: true, stopped: false }; },
    select: async (table, match, cols, opt) => { if (table === 'places') return copy(o.places || []); const from = { properties: w.rows, asana_writes: w.writes, changes: w.past }[table];
      if (!from) throw new Error('not a table this may read: ' + table);
      if (!cols || cols === '*' || (table !== 'properties' && !Object.keys(match || {}).length)) throw new Error('a whole ' + table + ' is never read');
      return copy(from.filter(r => !match || Object.keys(match).every(k => String(r[k]) === String(match[k]))).slice(0, (opt && opt.limit) || 1e9)); },
    update: async (table, match, patch, v) => { const r = w.rows.find(x => x.id === match.id); if (o.conflict && o.conflict-- > 0) { r.version++; } if (r.version !== v.version) throw Object.assign(new Error('changed'), { name: 'ConflictError' }); Object.assign(r, copy(patch)); r.version++; return [r]; },
    insert: async (table, rows2) => { w.changes.push.apply(w.changes, rows2.map(x => Object.assign({ table }, x))); return rows2; }
  };
  w.deps = () => ({ call: w.call, db: w.db, dir: w.dir, home: w.home, listings: LIST, helperUp: async () => w.up, say: s => w.said.push(s), sleep: async ms => { w.t += ms; if (o.onSleep) o.onSleep(ms, w); }, now: () => new Date(w.t), onLog: w.onLog });
  w.go = async line => { w.t += 60000; w.said = []; let r = null, err = null; try { r = await Z.main(line.split(' '), w.deps()); } catch (e) { err = e.message; } return { r, err, out: w.said.join('\n') }; };
  w.logs = re => fs.readdirSync(w.dir).filter(f => (re || /^zip-fill-(log|undo|prove)/).test(f)).sort();
  w.events = () => w.logs(/^zip-fill-(log|undo)/).reduce((all, f) => all.concat(fs.readFileSync(path.join(w.dir, f), 'utf8').trim().split('\n').map(x => JSON.parse(x))), []);
  w.proved = () => fs.writeFileSync(path.join(w.dir, 'zip-fill-prove-2026-12-21-000000-prove.jsonl'), JSON.stringify({ at: '2026-12-21T00:00:00Z', event: 'proof-start' }) + '\n' + JSON.stringify({ at: '2026-12-21T00:01:00Z', event: 'proof-done' }) + '\n');
  w.written = () => Object.keys(JSON.parse(fs.readFileSync(path.join(w.dir, 'zip-fill-written.json'), 'utf8')));
  w.count = f => JSON.parse(fs.readFileSync(path.join(w.home, f || 'zip-fill-count.json'), 'utf8')).n;
  return w;
}
const FNO = 'first NYC open --inbox-answered', FJO = 'first NJ open --inbox-answered';
const TEST = o => row(Object.assign({ gid: FP.TASK, market: 'NYC', address: '1 Test St', unit: '1A', stage: 'Prep', section: '🟡  In Prep to List' }, o));
const many = (k, o) => Array.from({ length: k }, () => row(Object.assign({ market: 'NYC', de: '10021' }, o)));
const ready = async (rows, o) => { const w = world(rows.concat(TEST()), o); w.proved(); const p = await w.go('plan'); if (p.err) throw new Error(p.err); w.calls.length = 0; return w; };

(async () => {
  /* ---------- plan ---------- */
  {
    const w = world([row({ market: 'NYC', de: '10021' }), row({ de: '07701', asana: '07702' }), row({ place: 'H9' }), row({ place: 'H9', de: '07703', stage: 'Sold', completed: true }), TEST()]);
    const p = await w.go('plan');
    check('plan: reads only', [p.err, w.calls.every(c => /^GET /.test(c)), w.puts.length, w.changes.length], [null, true, 0, 0]);
    check('plan: the counts by market and group', p.r.counts.filter(c => c.fill || c.differing).map(c => [c.state, c.group, c.fill, c.differing]), [['NYC', 'open', 1, 0], ['NJ', 'open', 1, 1], ['NJ', 'completed', 1, 0]]);
    check('plan: says the field, who the app is, who follows the test task, the ones with no zip of their own, the towns', [/enum; .*A dropdown in all three\./, /writes in Asana as: The app/, /Following the test task: Pat/, /changed fact: 1\./, /New York \(\d, manhattan\)/, /All three projects' were read by hand on 2026-12-22 and none starts on Zip/].map(re => re.test(p.out)), [true, true, true, true, true, true]);
    check('plan: a dated list, to read and to run from', fs.readdirSync(w.dir).map(f => /^zip-fill-plan-2026-12-22-\d{6}\.(json|md)$/.test(f)), [true, true]);
    for (const [name, o] of [['a number in one project', { types: { [LIST.NJ]: 'number' } }], ['text in one project, a dropdown in the others', { types: { [LIST.NJ]: 'text' } }], ['a date in all three', { kind: 'date' }]]) {
      const x = world([row({ de: '07701' }), TEST()], o); x.proved(); const a = await x.go('plan'), b = await x.go(FJO), c = await x.go('prove');
      check('the Zip field is ' + name + ': said, and nothing runs', [/STOP AND ASK MATT/.test(a.out), /cannot be filled/.test(b.err), /cannot be filled/.test(c.err), x.puts.length], [true, true, true, 0]);
    }
    const tx = world([row({ de: '07701' }), row({ de: UNLISTED }), TEST()], { kind: 'text' }); tx.proved(); const tp = await tx.go('plan'), tf = await tx.go(FJO);
    check('text in all three still works, as it is, and has no list to be missing from', [/Text in all three/.test(tp.out), tf.err, tx.raw], [true, null, ['07701', UNLISTED]]);
    const tu = await tx.go('undo ' + tx.logs(/^zip-fill-log/)[0]); check('  and its undo', [tu.err, tx.rows.slice(0, 2).map(x => tx.zip(x.asana_gid))], [null, [null, null]]);
  }
  /* ---------- the dropdown ---------- */
  {
    const w = await ready([row({ de: '07701' }), row({ de: UNLISTED }), row({ de: RETIRED })]), g = i => w.rows[i].asana_gid, p = await w.go('plan'), say = z => 'Asana\'s Zip list has no ' + z + '. Add it there first, then run plan again';
    check('a zip that is not a choice, or a switched-off one, is a person\'s, in words', [p.r.fill.map(e => e.gid), p.r.person.map(e => [e.gid, e.kind, e.why])], [[g(0)], [[g(1), 'choice', say(UNLISTED)], [g(2), 'choice', say(RETIRED)]]]);
    let r = await w.go(FJO); check('what is sent is the choice\'s own number, never the digits; what is not a choice is never sent and is no failure', [r.err, r.r.landed, w.raw, w.written()], [null, 1, ['z07701'], [g(0) + '|07701']]);
    check('  the group can pass', (await w.go('pass NJ open')).err, null);
    w.options.push({ gid: 'z' + UNLISTED, name: UNLISTED, enabled: true }); r = await w.go('rest NJ open'); check('added to Asana\'s list since: not sent on the old plan', [r.err, w.raw.length, /run plan again/.test(r.out)], [null, 1, true]);
    w.rows[0].asana.fields[ZIP] = '07701'; const q = await w.go('plan'); r = await w.go('rest NJ open'); check('  and a new plan takes it in', [q.r.fill.map(e => e.zip), r.err, w.raw], [[UNLISTED], null, ['z07701', 'z' + UNLISTED]]);
    // switched off while the run is going: a person's, not on the permanent list, not counted, and the run goes on
    const v = await ready([row({ de: '07701' }), row({ de: '07702' }), row({ de: '07703' })]); v.o.onSleep = () => { v.o.onSleep = null; v.options.find(x => x.name === '07702').enabled = false; };
    r = await v.go(FJO); check('a choice switched off mid-run: skipped for a person before anything is counted or listed', [r.err, v.raw, v.count(), v.written().length, new RegExp('For a person: .*' + v.rows[1].asana_gid + '.*has no 07702').test(r.out)], [null, ['z07701', 'z07703'], 2, 2, true]);
    // the check after a write: another choice there, and a choice cleared by a teammate
    const c = await ready(many(2), { onPut: (t0, z, y) => { if (!y.done) { y.done = true; y.setZip(t0.gid, null, 'u1'); } } }); await c.go(FNO); r = await c.go(FNO); check('a teammate clears it at once: the next run reads their edit in the stories, and the blank as blank', [r.err, c.events().filter(x => x.event === 'checked').map(x => x.landed)], [null, [false, true]]);
    const kinds = Array.from(new Set(w.tasks[g(0)].stories.map(s => s.resource_subtype))); check('the stories are the dropdown\'s own kind', kinds, ['enum_custom_field_changed']);
    const rec = w.events().find(x => x.event === 'before'); check('the record keeps the blank as nothing', [Object.keys(rec.record.fields).indexOf('📍 Zip Code') !== -1, rec.record.fields['📍 Zip Code']], [true, null]);
    const u = await w.go('undo ' + w.logs(/^zip-fill-log/)[0]); check('undo clears a choice with nothing, and reads it back as blank', [u.err, w.raw.slice(-1), w.zip(g(0))], [null, [null], null]);
  }
  /* ---------- prove ---------- */
  {
    const w = world([TEST({ asana: '10001' }), row({ de: '07701' })]);
    let p = await w.go('prove');
    check('prove: clears what was there, writes 10002, clears it, puts back what was there; that one task only', [p.err, w.puts], [null, [[FP.TASK, null], [FP.TASK, '10002'], [FP.TASK, null], [FP.TASK, '10001']]]);
    check('prove: each counted, none on the permanent list', [w.count(), fs.existsSync(path.join(w.dir, 'zip-fill-written.json'))], [4, false]);
    check('prove: looks at 5, 15, 30 and 60 seconds after each', (p.out.match(/At (\d+) s/g) || []).join(' '), Array(4).fill('At 5 s At 15 s At 30 s At 60 s').join(' '));
    const b = world([TEST()]); p = await b.go('prove'); check('prove, blank to begin with: writes and clears', [p.err, b.puts.map(x => x[1]), b.zip(FP.TASK)], [null, ['10002', null], null]);
    const held = world([TEST({ asana: '10002' })]); p = await held.go('prove'); check('prove: the test task holds the proof\'s first zip: it uses the other', [p.err, held.puts.map(x => x[1])], [null, [null, '10003', null, '10002']]);
    const noOne = world([TEST()]); noOne.options.splice(0, noOne.options.length, { gid: 'z10021', name: '10021', enabled: true }); p = await noOne.go('prove'); check('prove: neither of its zips in Asana\'s list: refused', [/no 10002 or 10003/.test(p.err), noOne.puts.length], [true, 0]);
    const off = world([TEST({ asana: '10001' })]); off.options.find(x => x.name === '10001').enabled = false; p = await off.go('prove'); check('prove: a zip there that could not be put back: refused, nothing cleared', [/could not be put back/.test(p.err), off.puts.length], [true, 0]);
    check('prove takes no task', [/first <state>/.test((await b.go('prove 9001')).err), (await (async () => { try { await Z.main(['prove'], Object.assign(b.deps(), { task: '9001' })); } catch (e) { return e.message; } })())], [true, 'The proof runs on the test listing only.']);
    for (const [name, o, up, re] of [['the desktop app runs', {}, true, /is running/], ['another name', { name: '2 Other St' }, false, /not the test listing/], ['complete', { completed: true }, false, /complete/], ['another project', { project: LIST.NJ }, false, /not in the NYC/]]) {
      const x = world([TEST(o)]); x.up = up; p = await x.go('prove'); check('prove refuses: ' + name, [re.test(p.err), x.puts.length], [true, 0]);
    }
    const c = world([TEST()], { onPut: (t, v, y) => { if (v) { t.followers.push({ gid: 'u9', name: 'Sam' }); } } });
    p = await c.go('prove'); check('prove: a new follower stops it, and it has not passed', [/A new follower: Sam/.test(p.err), /did NOT pass/.test(p.err), c.puts.length], [true, true, 1]);
    p = await c.go('prove'); check('prove: a proof that did not finish is not begun again until the zip is put back', [/put it back by hand/.test(p.err), c.puts.length], [true, 1]);
    c.setZip(FP.TASK, null, 'u1'); c.o.onPut = null; p = await c.go('prove'); check('prove: put back, it runs', p.err, null);
    const again = await ready(many(2), {}); again.o.onPut = (t, v) => { if (v) t.followers.push({ gid: 'u9', name: 'Sam' }); };
    p = await again.go('prove'); again.o.onPut = null; const n1 = again.puts.length, q = await again.go(FNO);
    check('a proof that failed cancels the one that passed before it', [/did NOT pass/.test(p.err), /run prove first/.test(q.err), again.puts.length], [true, true, n1]);
    again.setZip(FP.TASK, null, 'u1'); await again.go('prove'); check('  and a new one that passes opens it again', (await again.go(FNO)).err, null);
    const f = await (async () => { const x = world([row({ market: 'NYC', de: '10021' }), TEST()]); await x.go('plan'); return x.go(FNO); })();
    check('first refuses before the proof', /run prove first/.test(f.err), true);
  }
  /* ---------- Asana folds two changes one account makes soon after each other ---------- */
  for (const fold of [false, true, 'merge']) {
    const how = ' (fold: ' + fold + ')', runs = async (asana, o) => { const w = world([TEST({ asana })], Object.assign({ fold }, o)); const p = await w.go('prove'); return [w, p]; };
    let [w, p] = await runs(null); check('prove passes from blank' + how, [p.err, w.puts.map(x => x[1]), w.tasks[FP.TASK].stories.length], [null, ['10002', null], fold ? 0 : 2]);
    [w, p] = await runs('10021'); check('prove passes from a zip' + how, [p.err, w.puts.map(x => x[1]), w.zip(FP.TASK)], [null, [null, '10002', null, '10021'], '10021']);
    // at the clear, one thing more than our own story
    const at = change => ({ onPut: (t, v, y) => { if (y.puts.length === 2) change(t, y); } });
    const before = w0 => { const t = w0.tasks[FP.TASK]; w0.story(t, 'enum_custom_field_changed', 'u1', '📍 Zip Code', 'changed 📍 Zip Code from a to b'); w0.story(t, 'enum_custom_field_changed', 'app', '📍 Zip Code', 'changed 📍 Zip Code from b to blank'); w0.story(t, 'text_custom_field_changed', 'app', 'Note', 'changed Note'); w0.story(t, 'comment_added', 'u1'); };
    const drop = f => t => { const i = t.stories.findIndex(f); if (i === -1) throw new Error('no such story'); t.stories.splice(i, 1); }, zipBy = who => s => s.created_by.gid === who && s.custom_field && s.custom_field.name === '📍 Zip Code';
    for (const [name, change, re] of [['an older Zip story of the same account goes', drop(zipBy('app')), /fewer of the story kind enum/], ['somebody else\'s Zip story goes', drop(zipBy('u1')), /fewer of the story kind enum/], ['a story of another field goes', drop(s => s.custom_field && s.custom_field.name === 'Note'), /fewer of the story kind text/],
      ['a comment goes', drop(s => s.type === 'comment'), /fewer of the story kind comment/], ['somebody else adds a Zip story', (t, y) => y.story(t, 'enum_custom_field_changed', 'u1', '📍 Zip Code'), /new stories of the kind custom_field_changed/], ['a story of another field comes', (t, y) => y.story(t, 'text_custom_field_changed', 'app', 'Note'), /new stories of the kind custom_field_changed/],
      ['somebody else\'s Zip story is rewritten', t => { t.stories.find(zipBy('u1')).text = 'other'; }, /rewritten/], ['ours is under another name', (t, y) => { y.story(t, 'enum_custom_field_changed', null, '📍 Zip Code'); }, /new stories of the kind custom_field_changed/], ['another zip is there', (t, y) => { y.setZip(t.gid, '10077', 'u1'); }, /The zip now holds 10077/]]) {
      const x = world([TEST()], Object.assign({ fold }, at(change))); before(x); const q = await x.go('prove'); check('prove still stops when ' + name + how, [re.test(q.err), /did NOT pass/.test(q.err), x.puts.length], [true, true, 2]);
    }
    {
      const x = world([TEST()], { fold }); before(x); const q = await x.go('prove'); check('  and with those stories there and untouched it passes' + how, q.err, null);
    }
    // undo clears what the fill wrote soon before
    const u = await ready(many(2), { fold }); await u.go(FNO); const ul = 'undo ' + u.logs(/^zip-fill-log/)[0]; let r = await u.go(ul); check('undo soon after the fill' + how, [r.err, u.rows.slice(0, 2).map(x => u.zip(x.asana_gid))], [null, [null, null]]);
    const v = await ready(many(1), { fold }); await v.go(FNO); v.onLog = e => { if (e.event === 'written') throw new Error('the PC went off'); }; await v.go('undo ' + v.logs(/^zip-fill-log/)[0]); v.onLog = null; r = await v.go('undo ' + v.logs(/^zip-fill-log/)[0]); check('  and one that stopped after the clear is checked by the same rule' + how, [r.err, v.puts.length], [null, 2]);
    const c = await ready(many(1), { fold }); c.story(c.tasks[c.rows[0].asana_gid], 'comment_added', 'u1'); await c.go(FNO); c.o.onPut = drop(s => s.type === 'comment'); r = await c.go('undo ' + c.logs(/^zip-fill-log/)[0]); check('  but any other story gone stops it' + how, /^STOPPED.*fewer of the story kind comment/.test(r.err || ''), true);
    // is it still ours? Our story gone and somebody's there, or no story at all: it can't be told, so it is left
    for (const [name, then] of [['only a teammate\'s story is left', (t, y) => { t.stories = []; y.story(t, 'enum_custom_field_changed', 'u1', '📍 Zip Code'); }], ['no Zip story is left', t => { t.stories = []; }], ['a teammate changed it and the app\'s account changed it back', (t, y) => { y.setZip(t.gid, '10077', 'u1'); y.setZip(t.gid, '10021', 'app'); }]]) {
      const d = await ready(many(1), { fold }); await d.go(FNO); const g = d.rows[0].asana_gid; then(d.tasks[g], d); r = await d.go('undo ' + d.logs(/^zip-fill-log/)[0]); check('undo leaves it and names it when ' + name + how, [r.err, d.zip(g), d.puts.length, new RegExp('For a person: .*' + g).test(r.out)], [null, '10021', 1, true]);
    }
    // a fill is never given that rule
    const f = await ready(many(1), { fold }); f.setZip(f.rows[0].asana_gid, null, 'app'); f.o.onPut = drop(zipBy('app')); r = await f.go(FNO); f.o.onPut = null;
    const f2 = await ready(many(1), { fold }), t2 = f2.tasks[f2.rows[0].asana_gid]; f2.story(t2, 'enum_custom_field_changed', 'app', '📍 Zip Code'); f2.o.onPut = t => { t.stories = []; }; r = await f2.go(FNO); check('a fill with a Zip story gone stops, whoever made it' + how, [/^STOPPED.*1 fewer of the story kind enum_custom_field_changed/.test(r.err || ''), f2.puts.length], [true, 1]);
  }
  /* ---------- first, pass, rest ---------- */
  {
    const rows = many(30), w = await ready(rows);
    let r = await w.go('rest NYC open'); check('rest refuses without a pass', [/has not passed/.test(r.err), w.puts.length], [true, 0]);
    r = await w.go('pass NYC open'); check('pass refuses when nothing landed', [/Not passed/.test(r.err)], [true]);
    const t0 = w.t; r = await w.go(FNO);
    check('first: five, one at a time, a minute each', [r.err, r.r.landed, w.puts.length, (w.t - t0) / 1000 >= 300], [null, 5, 5, true]);
    const nb = await ready(many(1)); r = await nb.go('first NYC open');
    check('first NYC open without its flag: refused, with the flag named, and nothing sent', [/whose inbox/.test(r.err), /--inbox-answered/.test(r.err), nb.puts.length, nb.calls.length], [true, true, 0, 0]);
    check('no comment, name or anything but the Zip is ever sent', [w.calls.filter(c => !/^GET /.test(c)).every(c => /^PUT \/tasks\/\d+$/.test(c)), rows.slice(0, 5).every(x => w.tasks[x.asana_gid].stories.every(s => s.type !== 'comment'))], [true, true]);
    check('the log: the whole record before, then writing, written, checked', w.events().slice(0, 4).map(x => [x.event, !!x.record]), [['before', true], ['writing', false], ['written', false], ['checked', false]]);
    r = await w.go('first NYC closed'); check('closed waits for open\'s pass', /NYC open comes first/.test(r.err), true);
    r = await w.go(FJO); check('New Jersey waits for New York', /NYC open comes first/.test(r.err), true);
    r = await w.go('pass NYC open'); check('pass records it, and writes nothing in Asana', [r.err, w.puts.length], [null, 5]);
    r = await w.go(FNO); check('first is over once passed', /passed already/.test(r.err), true);
    const before = w.t; r = await w.go('rest NYC open');
    check('rest: the others, each read again', [r.err, r.r.sent, w.puts.length, w.events().filter(x => x.event === 'checked').length], [null, 25, 30, 30]);
    check('rest: 5 seconds between writes and a minute after each batch', (w.t - before - 60000) / 1000, 24 * 5 + 2 * 60);
    check('the permanent list holds every task and zip', [w.written().length, w.written()[0]], [30, rows[0].asana_gid + '|10021']);
    check('the counts', w.count(), 30);
  }
  {
    const w = await ready(many(3)); let r = await w.go(FNO);
    check('a group of three: all three are the trial', [r.err, r.r.landed], [null, 3]); r = await w.go('pass NYC open'); check('and it can pass', r.err, null);
  }
  {
    // one to three in a group, none at all in New York's open one, and one zip not in Asana's list
    const w = await ready([row({ market: 'NYC', de: '10021', stage: 'Sold' })].concat(many(3, { completed: true, stage: 'Sold' }), row({ de: '07701' }), row({ de: '07702', completed: true }), row({ de: UNLISTED, completed: true })));
    let r = await w.go('first NYC closed'); check('nothing sent yet: the first run ever wants Matt\'s answer, whichever group it is', [/--inbox-answered/.test(r.err), w.calls.length, w.puts.length], [true, 0, 0]);
    const steps = []; for (const s of ['first NYC closed --inbox-answered', 'pass NYC closed', 'first NYC completed', 'pass NYC completed', 'first NJ open', 'pass NJ open', 'first NJ completed', 'pass NJ completed']) { r = await w.go(s); steps.push(r.err); }
    check('small groups: first and pass for each, on one plan, and no rest is needed', [steps, w.puts.length], [Array(8).fill(null), 6]);
    r = await w.go('rest NYC completed'); check('  rest there sends nothing and does no harm', [r.err, r.r.sent], [null, 0]);
  }
  /* the plan may be a day old: what is sent is worked out again first, and looked at again right before each write */
  {
    const rows = [row({ typed: '07701' }), row({ typed: '07702' }), row({ place: 'H1' }), row({ place: 'H2' }), row({ typed: '07704' }), row({ place: 'H1', typed: '07703', asana: '07703' }), row({ place: 'H2', typed: '07703', asana: '07703' })], w = await ready(rows);
    const fix = (r0, z) => { if (z) r0.core.facts.zip = { value: z, source: 'Matt', bySource: { Matt: z } }; else r0.core.facts = {}; };
    fix(w.rows[0], '07711'); fix(w.rows[1], null); fix(w.rows[5], '07712');
    const r = await w.go(FJO), out = w.events().filter(x => x.event === 'skipped').map(x => x.gid);
    check('corrected or removed since the plan, its own or the home\'s other listing\'s: not sent', [r.err, w.puts, out], [null, [[rows[3].asana_gid, '07703'], [rows[4].asana_gid, '07704']], [0, 1, 2].map(i => rows[i].asana_gid)]);
    const v = await ready([row({ typed: '07704' })]); v.rows[0].core.facts.zip = { value: '07705', source: 'Matt', bySource: { Matt: '07705' } }; const vr = await v.go(FJO);
    check('a new zip not in the plan: said, and the group is not finished', [v.puts.length, /run plan again/.test(vr.out), /Not passed/.test((await v.go('pass NJ open')).err), v.events().filter(x => x.event === 'first-done').map(x => x.why)], [0, true, true, ['plan again']]);
    const y = await ready([row({ typed: '07704' })]); y.past.push({ property_id: y.rows[0].id, field: 'zip', source: 'Asana', new_value: '07704', note: null }); await y.go(FJO); check('found to have held a zip since the plan: not sent', y.puts.length, 0);
    const o1 = await ready([row({ place: 'H1', typed: '07703' }), row({ place: 'H1', typed: '07703', asana: '07703' })]); fix(o1.rows[0], null); const oq = await o1.go(FJO);
    check('its own zip removed since the plan: not sent from the home\'s other listing either, until a new plan', [oq.err, o1.puts.length, /run plan again/.test(oq.out)], [null, 0, true]);
    await o1.go('plan'); await o1.go(FJO); check('  and a new plan may take it from there', o1.puts.map(x => x[1]), ['07703']);
    // changed while the run was going
    const m = await ready([row({ typed: '07701' }), row({ typed: '07702' }), row({ de: '07702' }), row({ place: 'H1' }), row({}), row({ typed: '07706' }), row({ place: 'H1', de: '07703', asana: '07703' })]); m.rows[4].core.facts = { zip: { bySource: { Matt: '07705' } } }; await m.go('plan');
    m.o.onSleep = () => { m.o.onSleep = null; fix(m.rows[1], null); m.rows[2].de.zip = null; m.rows[6].de.zip = '07713'; m.rows[4].asana_gid = '4444'; };
    const g4 = m.rows[4].asana_gid, q = await m.go(FJO), why = m.events().filter(x => x.event === 'skipped').map(x => x.why);
    check('and the same while a run is going', [q.err, m.puts.map(x => x[1]), why], [null, ['07701', '07706'], ['The listing\'s own zip has changed since the plan', 'The listing\'s own zip has changed since the plan', 'The listing its zip came from says something else now', 'The listing is linked to another task now']]);
    // rest works it out again too
    const s = await ready(many(8, { market: 'NYC' })); await s.go(FNO); await s.go('pass NYC open'); s.rows[6].de.zip = null; const sr = await s.go('rest NYC open'); check('rest: the same', [sr.err, s.puts.length], [null, 7]);
    // two units of a building stand behind this one; one is corrected while the run goes
    const b = await ready([apt('a', '1A', { address: '9 Sample St' }), apt('b', '2A', { typed: '10021', asana: '10021', address: '9 Sample St' }), apt('c', '3A', { typed: '10021', asana: '10021', address: '9 Sample St' }), row({ market: 'NYC', de: '10021' })].reverse(), { places: B }); b.o.onSleep = () => { b.o.onSleep = null; fix(b.rows[1], null); };
    await b.go(FNO); check('the units behind a zip are asked again too', [b.puts.length, b.events().filter(x => x.event === 'skipped').map(x => x.why)], [1, ['The listing its zip came from says something else now']]);
  }
  /* what is skipped, on the live task */
  {
    const rows = many(9), w = await ready(rows), g = i => rows[i].asana_gid;
    w.setZip(g(0), '10099', 'u1'); w.tasks[g(1)].memberships[0].project.gid = LIST.NJ; w.tasks[g(2)].name = '77 Elsewhere Ave'; w.tasks[g(3)].name += ' [Duplicate]'; delete w.tasks[g(4)]; w.tasks[g(5)].completed = true;
    w.rows[6].asana_gid = '4444'; w.rows[7].de.zip = '10022';
    const r = await w.go(FNO), why = w.events().filter(x => x.event === 'skipped').map(x => x.why);
    check('skipped and logged: filled, moved, renamed, [Duplicate], gone, completed since, relinked, its own zip changed', [r.err, w.puts, why], [null, [[g(8), '10021']],
      ['It does not come out the same as in the plan any more', 'It does not come out the same as in the plan any more', 'Zip is already filled', 'The task is not in its state\'s listings project', 'The task\'s name does not read as the listing\'s address', 'The task is marked [Duplicate]', 'the task is gone', 'The task was completed since the plan']]);
    check('a filled zip is left alone', w.zip(g(0)), '10099');
    const x = await ready(many(1), { taskType: 'number' }), q = await x.go(FNO); check('a number field on the task: refused', [/cannot be filled/.test(q.err), x.puts.length], [true, 0]);
  }
  /* every kind of change stops it */
  const KINDS = [['a follower', t => t.followers.push({ gid: 'u9', name: 'Sam' }), 'follower_added', true], ['a comment', () => {}, 'comment_added', true], ['a subtask', t => t.subtasks.push({ gid: 'k9', name: 'Step', completed: false }), 'subtask_added', true],
    ['the status', t => { t.custom_fields[0].enum_value = { gid: 'e2', name: 'Closed' }; }, 'enum_custom_field_changed', true, 'Listing Status'], ['the section', t => { t.memberships[0].section = { gid: 'sec2', name: '🪦  Graveyard' }; }, 'section_changed', true],
    ['the due date', t => { t.due_on = '2027-01-01'; }, 'due_date_changed', false], ['the assignee', t => { t.assignee = { gid: 'u2', name: 'Lee' }; }, 'assigned', false], ['completion', t => { t.completed = true; }, 'marked_complete', false],
    ['another field', t => { t.custom_fields[1].text_value = t.custom_fields[1].display_value = 'new'; }, 'text_custom_field_changed', false, 'Note'], ['the name', t => { t.name += ' A'; }, 'name_changed', false]];
  for (const [name, change, sub, matt, field] of KINDS) {
    const w = await ready(many(2), { onPut: (t, v, y) => { if (y.done) return; y.done = true; change(t); y.story(t, sub, y.who, field); } });
    let r = await w.go(FNO); const gid = w.puts[0][0];
    check('a change of ' + name + ' stops it' + (matt ? ', and goes to Matt' : ''), [/^STOPPED/.test(r.err || ''), /goes to Matt/.test(r.err || ''), w.puts.length], [true, matt, 1]);
    r = await w.go(FNO); check('  and a new run stops on it too, when nobody made it', [/^STOPPED/.test(r.err || ''), w.puts.length], [true, 1]);
    r = await w.go('pass NYC open'); check('  and pass refuses', /not checked yet/.test(r.err || ''), true);
    w.tasks[gid].stories.forEach(s => { if (s.resource_subtype === sub && (!field || s.custom_field.name === field)) s.created_by = { gid: 'app', resource_type: 'user' }; });
    r = await w.go(FNO); check('  the app\'s own account is not a teammate', /^STOPPED/.test(r.err || ''), true);
    w.tasks[gid].stories.forEach(s => { if (s.resource_subtype === sub && (!field || s.custom_field.name === field)) s.created_by = { gid: 'u1', resource_type: 'user' }; });
    r = await w.go(FNO); check('  a teammate\'s edit: ' + (matt ? 'still waits for Matt' : 'the run goes on'), [/^STOPPED/.test(r.err || ''), w.puts.length], matt ? [true, 1] : [false, 2]);
    if (matt) { r = await w.go(FNO + ' --matt-saw ' + gid); check('  and goes on once Matt has seen it', [r.err, w.puts.length], [null, 2]); }
  }
  {
    // a teammate types another zip right after ours
    const w = await ready(many(2), { onPut: (t, v, y) => { if (!y.done) { y.done = true; y.setZip(t.gid, '10077', 'u1'); } } });
    let r = await w.go(FNO); check('another zip there: stopped', /The zip now holds 10077/.test(r.err), true);
    r = await w.go(FNO); check('typed by a teammate: the next run goes on, and leaves it', [r.err, w.zip(w.puts[0][0]), w.puts.length], [null, '10077', 2]);
    const x = await ready(many(2), { onPut: (t, v, y) => { if (!y.done) { y.done = true; y.setZip(t.gid, '10077', null); y.story(t, 'enum_custom_field_changed', null, '📍 Zip Code'); } } });
    await x.go(FNO); r = await x.go(FNO); check('changed by a rule: it stays stopped', /^STOPPED/.test(r.err), true);
  }
  /* an edit the app's own account made: the workspace's own when it asked for it, else Matt's to clear */
  {
    const note = (t, y) => { t.custom_fields[1].text_value = t.custom_fields[1].display_value = 'new'; y.story(t, 'text_custom_field_changed', 'app', 'Note'); };
    const once = change => ({ onPut: (t, v, y) => { if (!y.done) { y.done = true; change(t, y); } } });
    // rows: what the workspace queued → does the next run go on?
    const goes = async (change, rowOf, flag, noteName) => { const w = await ready(many(2), Object.assign(once(change), { noteName })); await w.go(FNO); const g = w.puts[0][0]; if (rowOf) w.writes.push(Object.assign({ task_gid: g, status: 'done', done_at: new Date(w.t).toISOString() }, rowOf)); const r = await w.go(FNO + (flag ? ' --matt-saw ' + g : '')); return [!r.err, w.puts.length]; };
    const on = [true, 2], off = [false, 1], FIX = { field: 'fix', asana_field: 'Dates and links' }, N = { field: 'county', asana_field: 'Note', value: 'new' };
    check('a field the workspace itself asked for: the run goes on', await goes(note, N), on);
    check('not asked for: it stops, until Matt has seen it', [await goes(note), await goes(note, null, true)], [off, on]);
    check('asked for on another task, another field, before our write, or still waiting: it stops', [await goes(note, Object.assign({}, N, { task_gid: '1' })), await goes(note, Object.assign({}, N, { asana_field: '📍 County' })), await goes(note, Object.assign({}, N, { done_at: '2026-12-22T14:00:00Z' })), await goes(note, Object.assign({}, N, { status: 'waiting', done_at: null }))], [off, off, off, off]);
    check('asked for, but it failed or is still being sent: it stops', [await goes(note, Object.assign({}, N, { status: 'failed' })), await goes(note, Object.assign({}, N, { status: 'working', done_at: null }))], [off, off]);
    check('asked for with another value: it stops', [await goes(note, Object.assign({}, N, { value: 'old' })), await goes(note, Object.assign({}, N, { value: null }))], [off, off]);
    check('asked for once, changed twice: it stops', await goes((t, y) => { note(t, y); y.story(t, 'text_custom_field_changed', 'app', 'Note'); }, N), off);
    const CS = '🗓️ CS Date', cs = (t, y) => { t.custom_fields[1].text_value = t.custom_fields[1].display_value = '2026-12-20'; y.story(t, 'date_custom_field_changed', 'app', CS); };
    check('asked for from the dates form', [await goes(cs, { field: 'fix', asana_field: 'Dates and links', value: { contractOn: { from: null, to: '2026-12-20' } } }, false, CS), await goes(cs, { field: 'fix', asana_field: 'Dates and links', value: { closedOn: { from: null, to: '2026-12-20' } } }, false, CS)], [on, off]);
    check('the dates form with another day, or a day it only held: it stops', [await goes(cs, Object.assign({}, FIX, { value: { contractOn: { from: null, to: '2026-12-21' } } }), false, CS), await goes(cs, Object.assign({}, FIX, { value: { contractOn: { from: '2026-12-20', to: '2026-12-20' } } }), false, CS)], [off, off]);
    const zip = z => (t, y) => { y.setZip(t.gid, z, 'app'); };
    check('another zip, typed on the listing\'s page or on the Errors page: the run goes on', [await goes(zip('10077'), { field: 'zip', asana_field: ZIP, value: '10077' }), await goes(zip('10077'), { field: 'fix', asana_field: 'Dates and links', value: { zip: { from: '10021', to: '10077' } } })], [on, on]);
    check('another zip nobody asked for, or not the one asked for: it stops, until Matt has seen it', [await goes(zip('10077')), await goes(zip('10077'), { field: 'zip', asana_field: ZIP, value: '10078' }), await goes(zip('10077'), null, true)], [off, off, on]);
    const move = (t, y) => { t.memberships[0].section = { gid: 'sec2', name: '🪦  Graveyard' }; y.story(t, 'section_changed', 'app'); }, stage = { field: 'stage', asana_field: 'Listing Status', value: 'lost' };
    check('a stage change asked for in the workspace needs no word from Matt; one that was not does', [await goes(move, stage), await goes(move), await goes(move, null, true)], [on, off, on]);
    const status = (t, y) => { t.custom_fields[0].enum_value = { gid: 'e2', name: 'Closed' }; y.story(t, 'enum_custom_field_changed', 'app', 'Listing Status'); };
    check('a stage change to another section than the task is in now: it stops', await goes(move, Object.assign({}, stage, { value: 'back-active' })), off);
    check('the workspace never writes the status itself: a stage row does not explain one', await goes(status, stage), off);
    const rule = (t, y) => { note(t, y); t.stories[t.stories.length - 1].created_by = null; };
    check('an edit by nobody, a rule\'s: it stops, until Matt has seen it', [await goes(rule, N), await goes(rule, null, true)], [off, on]);
    // what leaves no story at all
    for (const [name, change, line] of [['a subtask ticked', t => { t.subtasks[0].completed = true; }, /A subtask changed/], ['a comment deleted', t => { t.stories = t.stories.filter(s => s.type !== 'comment'); }, /1 fewer of the story kind comment_added/],
      ['a section renamed', t => { t.memberships[0].section.name = '🟢  Active now'; }, /A project or section changed/], ['a project renamed', t => { t.memberships[0].project.name = 'Listings 2'; }, /A project or section changed/], ['a follower gone', t => { t.followers = []; }, /A follower went/]]) {
      const w = await ready(many(3)); w.rows.slice(0, 3).forEach(x => { const t = w.tasks[x.asana_gid]; t.subtasks.push({ gid: 'k1', name: 'Step', completed: false }); w.story(t, 'comment_added', 'u1'); });
      w.o.onPut = t => { w.o.onPut = null; change(t); }; await w.go(FNO); const g = w.puts[0][0], other = w.rows[1].asana_gid;
      const a = await w.go(FNO), b = await w.go(FNO + ' --matt-saw ' + other), c = await w.go(FNO + ' --matt-saw ' + g), e = w.events().filter(x => x.event === 'checked' && x.gid === g).pop();
      check(name + ': it stops with nothing said, and for another task\'s number; --matt-saw clears it and the log says what differed', [/^STOPPED/.test(a.err || ''), /^STOPPED/.test(b.err || ''), c.err, w.puts.length, !!e && e.mattSaw === true && line.test(e.note) && /Matt has seen/.test(e.note)], [true, true, null, 3, true]);
      const n = w.puts.length, u = await w.go('undo ' + w.logs(/^zip-fill-log/)[0]); check('  and nothing more goes to that task, not even undo: it is named for a person', [u.err, w.puts.length, w.zip(g), new RegExp('For a person: .*' + g).test(u.out)], [null, n, '10021', true]);
    }
    {
      // a clear that got stuck, with no story to explain what differs
      const w = await ready(many(2)); await w.go(FNO); w.o.onPut = t => { w.o.onPut = null; t.followers = []; }; const ul = 'undo ' + w.logs(/^zip-fill-log/)[0], a = await w.go(ul), g = w.puts[2][0], b = await w.go(ul + ' --matt-saw ' + g);
      check('a stuck clear is cleared the same way, and the undo goes on', [/^STOPPED/.test(a.err || ''), b.err, w.rows.slice(0, 2).map(x => w.zip(x.asana_gid))], [true, null, [null, null]]);
      for (const back of [false, true]) {
        const q = await ready(many(2)); q.o.onPut = t => { q.o.onPut = null; t.followers.push({ gid: 'u9', name: 'Sam' }); }; await q.go(FNO); const qg = q.puts[0][0]; if (back) q.tasks[qg].followers.pop();
        const z = await q.go('undo ' + q.logs(/^zip-fill-log/)[0] + ' --matt-saw ' + qg); check('undo --matt-saw on a fill that stopped and was never checked again' + (back ? ', with nothing differing any more' : '') + ': noted, its zip left, named', [z.err, q.puts.length, q.zip(qg), q.events().some(x => x.event === 'checked' && x.gid === qg && x.mattSaw === true), new RegExp('For a person: .*' + qg).test(z.out)], [null, 1, '10021', true, true]);
      }
      { const q = await ready(many(2)); await q.go(FNO); const qg = q.puts[0][0], z = await q.go('undo ' + q.logs(/^zip-fill-log/)[0] + ' --matt-saw ' + qg); check('  and on one that was checked and clean: left too, the others cleared', [z.err, q.rows.slice(0, 2).map(x => q.zip(x.asana_gid)), new RegExp('For a person: .*' + qg).test(z.out)], [null, ['10021', null], true]); }
      // another zip later for the task Matt has seen: planned for a person, never sent
      const v = await ready([row({ typed: '07701' }), row({ typed: '07702' })], { onPut: (t, z, y) => { if (!y.done) { y.done = true; t.followers = []; } } }); await v.go(FJO); const vg = v.puts[0][0]; await v.go('first NJ open --matt-saw ' + vg);
      v.setZip(vg, null, 'u1'); v.rows[0].asana.fields[ZIP] = null; v.rows[1].asana.fields[ZIP] = '07702'; v.rows[0].core.facts.zip.bySource.Matt = '07709'; const p = await v.go('plan');
      v.rows[0].asana.fields[ZIP] = '07701'; v.rows[0].core.facts.zip.bySource.Matt = '07701'; const p1 = await v.go('plan'); check('plan names a task Matt has seen whose zip landed', p1.r.person.map(x => [x.gid, x.kind, /holds 07701/.test(x.why)]), [[vg, 'seen', true]]);
      check('a task Matt has seen is a person\'s from then on', [p.r.fill.length, p.r.person.map(x => [x.gid, x.kind])], [0, [[vg, 'seen']]]);
    }
    // the two clocks
    for (const skew of [6e5, -6e5]) {
      const mine = (t, y) => { note(t, y); t.stories[t.stories.length - 1].created_by = { gid: 'u1', resource_type: 'user' }; };
      const w = await ready(many(2), Object.assign(once(mine), { skew })); await w.go(FNO); const r = await w.go(FNO); check('Asana\'s clock ' + (skew > 0 ? 'behind' : 'ahead of') + ' this PC\'s: a teammate\'s edit is still seen', [r.err, w.puts.length], [null, 2]);
    }
    {
      // the teammate's edit of that field was there before; the new one is nobody's
      const w = await ready(many(2), Object.assign(once(rule), { skew: -6e5 })); w.rows.slice(0, 2).forEach(x => w.story(w.tasks[x.asana_gid], 'text_custom_field_changed', 'u1', 'Note'));
      await w.go(FNO); const r = await w.go(FNO); check('an edit from before the write explains nothing, whatever the clocks say', [/^STOPPED/.test(r.err || ''), w.puts.length], [true, 1]);
    }
    const w = await ready(many(2), once(note)), r = await w.go(FNO); check('the stop says how to go on', /--matt-saw \d+/.test(r.err), true);
  }
  /* the cap, the count and the files */
  {
    const w = await ready(many(8)), day = '2026-12-22', set = c => fs.writeFileSync(path.join(w.home, 'zip-fill-count.json'), c);
    set('{"day":"' + day + '","n":98}');
    let r = await w.go(FNO); check('the 101st write of the day is not sent', [/100 changes are used up/.test(r.err), w.puts.length, w.count()], [true, 2, 100]);
    set('nonsense'); r = await w.go(FNO); check('a damaged count stops it', [/cannot be read/.test(r.err), w.puts.length], [true, 2]);
    set('{"day":"' + day + '","n":0}'); fs.renameSync(path.join(w.dir, 'zip-fill-written.json'), path.join(w.dir, 'gone'));
    for (const c of ['plan', FNO, 'pass NYC open']) { r = await w.go(c); check('the permanent list missing while a log shows a write: ' + c + ' stops', [/is missing/.test(r.err), w.puts.length], [true, 2]); }
    fs.writeFileSync(path.join(w.dir, 'zip-fill-written.json'), '{"1|10021":"x"}'); check('a list that lacks what a log shows', /lacks a zip/.test((await w.go(FNO)).err), true);
    fs.writeFileSync(path.join(w.dir, 'zip-fill-written.json'), '{'); check('a damaged list', /cannot be read/.test((await w.go(FNO)).err), true);
    fs.renameSync(path.join(w.dir, 'gone'), path.join(w.dir, 'zip-fill-written.json'));
    fs.appendFileSync(path.join(w.dir, w.logs(/^zip-fill-log/)[0]), '{"event":"wri'); check('a log line that cannot be read stops it', /cannot be read/.test((await w.go(FNO)).err), true);
    {   // never more than 50 people told at once (notices.js): every task here is followed by one, or by thirty
      const c = await ready(many(60)); await c.go(FNO); await c.go('pass NYC open'); c.taken.length = 0; r = await c.go('rest NYC open');
      check('rest sends what 50 people follow, counts it once, and says more wait', [r.err, c.puts.length, c.taken, /5 more wait/.test(r.out)], [null, 55, [50], true]);
      r = await c.go('rest NYC open'); check('  and the next run sends the rest', [r.err, c.puts.length, c.taken], [null, 60, [50, 5]]);
      c.stopped = true; const n = c.puts.length, ul = 'undo ' + c.logs(/^zip-fill-log/)[0]; r = await c.go(ul);
      check('stopped: undo sends nothing, and the pass still stands', [/Matt starts them again/.test(r.err), c.puts.length, c.events().some(x => x.event === 'unpass')], [true, n, false]);
      require('../helper/notices.js').state.held = false; c.stopped = false; c.away = true; r = await c.go(ul);
      check('the count can\'t be reached: it says so, never that Matt stopped it, and sends nothing', [/could not be looked up/.test(r.err), /stopped|Matt/.test(r.err), c.puts.length], [true, false, n]);
      const big = await ready(many(1)); big.tasks[big.rows[0].asana_gid].followers = Array.from({ length: 51 }, (_, i) => ({ gid: 'f' + i, name: 'N' + i })); r = await big.go(FNO);
      check('one task with 51 followers is refused, in words, and nobody else is stopped', [/tell 51 people at once, and the limit is 50/.test(r.err), big.puts.length, big.taken], [true, 0, []]);
    }
    {   // first: what one run takes adds up to 50 at most, even when every task it looks at is skipped; then it says so and nobody is stopped
      const c = await ready(many(20)), fans = Array.from({ length: 8 }, (_, i) => ({ gid: 'f' + i, name: 'N' + i }));
      c.rows.forEach(x => { const t = c.tasks[x.asana_gid]; if (t) t.followers = fans; }); c.taken.length = 0;
      r = await c.go(FNO); const sum = c.taken.reduce((a, b) => a + b, 0); check('first never takes more than 50 in a run', [r.err, sum <= 50, sum > 0, c.puts.length > 0], [null, true, true, true]);
      // a follower added between the count and the write: refused, and the zip is not on the permanent list, in the log or in the day's count
      const e = await ready(many(1)), t = e.tasks[e.rows[0].asana_gid]; let reads = 0; const all = [{ gid: 'a', name: 'A' }, { gid: 'b', name: 'B' }];
      Object.defineProperty(t, 'followers', { configurable: true, enumerable: true, get: () => (++reads > 1 ? all : all.slice(0, 1)) });
      r = await e.go(FNO); const f = path.join(e.dir, 'zip-fill-written.json'), list = fs.existsSync(f) ? Object.keys(JSON.parse(fs.readFileSync(f, 'utf8'))) : [];
      check('refused at the last moment: nothing sent, and no trace of it as sent', [/was not sent/.test(r.err || ''), e.puts.length, list.length, e.events().some(x => x.event === 'writing')], [true, 0, 0, false]);
      check('a plain follower list: it can still go', [(delete t.followers, t.followers = all, (await e.go(FNO)).err), e.puts.length], [null, 1]);
    }
    const b = await ready(many(120)); b.rows.forEach(x => { if (b.tasks[x.asana_gid]) b.tasks[x.asana_gid].followers = []; }); r = await b.go(FNO); await b.go('pass NYC open'); r = await b.go('rest NYC open');
    check('rest stops at the hundredth, with every one read again', [/used up/.test(r.err), b.puts.length, b.events().filter(x => x.event === 'checked').length], [true, 100, 100]);
    b.t += 864e5; r = await b.go('rest NYC open'); check('a plan over a day old is refused', [/over a day old/.test(r.err), b.puts.length], [true, 100]);
    b.rows.forEach(x => { if (b.tasks[x.asana_gid]) x.asana.fields[ZIP] = b.zip(x.asana_gid); }); await b.go('plan'); r = await b.go('rest NYC open'); check('the next day, on a new plan, the last of them', [r.err, b.puts.length], [null, 120]);
    const l = await ready(many(1)); fs.writeFileSync(path.join(l.dir, 'zip-fill.lock'), String(process.pid)); check('one run at a time', /Another zip run/.test((await l.go(FNO)).err), true);
    fs.writeFileSync(path.join(l.dir, 'zip-fill.lock'), '999999999'); check('a lock left by a run that died is taken over', (await l.go(FNO)).err, null);
  }
  {
    // a person cleared one of ours: never sent again
    const rows = many(6), w = await ready(rows); await w.go(FNO); await w.go('pass NYC open');
    w.setZip(rows[0].asana_gid, null, 'u1'); w.rows.forEach(x => { x.asana.fields[ZIP] = w.zip(x.asana_gid); }); const p = await w.go('plan'), r = await w.go('rest NYC open');
    check('a zip a person cleared stays cleared', [p.r.person.map(e => [e.gid, e.kind]), r.r.sent, w.zip(rows[0].asana_gid)], [[[rows[0].asana_gid, 'sent']], 1, null]);
  }
  /* stopped dead at each step of the log, then begun again */
  for (const step of ['before', 'writing', 'written', 'checked']) {
    const rows = many(2), w = await ready(rows);
    w.onLog = x => { if (x.event === step) throw new Error('the PC went off'); };
    let r = await w.go(FNO); w.onLog = null; const gone = r.err;
    r = await w.go(FNO);
    // "writing" is logged before the write: that one never left, stays blank and is never sent again
    const sentTwice = rows.some(x => w.puts.filter(q => q[0] === x.asana_gid).length > 1);
    check('stopped at "' + step + '", then run again', [gone, r.err, sentTwice, rows.map(x => w.zip(x.asana_gid))], ['the PC went off', null, false, step === 'writing' ? [null, '10021'] : ['10021', '10021']]);
    if (step === 'writing') check('  the one that never left is on the person\'s list', [/For a person/.test(r.out), w.events().some(x => x.event === 'checked' && x.landed === false && x.person)], [true, true]);
  }
  /* no clear answer, a refusal, and an Asana that keeps nothing */
  {
    const off = () => new Error('Asana couldn\'t be reached'), no = () => Object.assign(new Error('Asana answered 400'), { status: 400 });
    let w = await ready(many(3), { failPut: k => (k === 1 ? { error: off(), lands: true } : null) }), r = await w.go(FNO);
    check('no answer, but it landed: looked at, and the run goes on', [r.err, r.r.landed, w.puts.length], [null, 3, 3]);
    w = await ready(many(3), { failPut: k => (k === 1 ? { error: no() } : null) }); r = await w.go(FNO);
    check('refused and blank: a person\'s, and the run stops', [/did not take the change/.test(r.err), w.puts.length], [true, 1]);
    r = await w.go(FNO); check('  the next run leaves that one alone', [r.err, r.r.landed, w.puts.length], [null, 2, 3]);
    w = await ready(many(9), { deaf: true }); r = await w.go(FNO); check('taken but still blank, twice: the run stops there', [/kept nothing/.test(r.err), w.puts.length], [true, 2]);
    check('  and pass refuses', /Not passed/.test((await w.go('pass NYC open')).err), true);
    w = await ready([row({ market: 'NYC', de: '10021' }), row({ market: 'NYC', de: '10021', stage: 'Sold' }), row({ de: '07701' })], { deaf: true }); r = await w.go(FNO);
    check('a group of one that Asana did not keep: not finished', [r.err, r.r.landed, /none of them landed/.test(r.out), w.events().filter(x => x.event === 'first-done').map(x => x.why)], [null, 0, true, ['none landed']]);
    check('  so no later group starts, and it does not pass', [(await w.go('first NYC closed')).err, (await w.go(FJO)).err, (await w.go('pass NYC open')).err].map(e => /NYC open comes first|Not passed/.test(e)), [true, true, true]);
    {
      const ul = w.logs(/^zip-fill-log/).find(f => /-first-NYC-open/.test(f)); check('  the message names the way out', r.out.includes('undo ' + ul), true);
      const n = w.puts.length, u = await w.go('undo ' + ul); check('  undo of that log clears nothing and closes the trial', [u.err, u.r.cleared, w.puts.length], [null, 0, n]);
      w.o.deaf = false; await w.go('plan'); const a = await w.go('first NYC closed'); await w.go('pass NYC closed'); const b = await w.go(FJO); check('  and after a new plan the later groups go on', [a.err, a.r && a.r.landed, b.err, b.r && b.r.landed], [null, 1, null, 1]);
    }
    w = await ready(many(9)); w.o.failPut = k => { w.o.deaf = k === 2; return null; }; r = await w.go(FNO); check('one blank among those that land: the run goes on to five', [r.err, r.r.landed, w.puts.length], [null, 5, 6]);
    w = await ready(many(9)); await w.go(FNO); await w.go('pass NYC open'); let first = true; w.o.failPut = () => { if (!first) return null; first = false; return { error: off(), lands: true }; };
    r = await w.go('rest NYC open'); check('rest: no answer but it landed: all the others still go', [r.err, w.puts.length], [null, 9]);
    w = await ready(many(9)); await w.go(FNO); await w.go('pass NYC open'); w.o.onPut = (t, v, y) => { if (!y.done) { y.done = true; t.followers.push({ gid: 'u9', name: 'Sam' }); } };
    r = await w.go('rest NYC open'); check('rest: a change on one stops it, with the rest of the batch still checked', [/A new follower/.test(r.err), w.events().filter(x => x.event === 'writing').length - w.events().filter(x => x.event === 'checked').length], [true, 1]);
    w = await ready(many(50)); await w.go(FNO); await w.go('pass NYC open'); w.o.deaf = true; r = await w.go('rest NYC open');
    check('rest: two that Asana did not keep, and no other batch is sent', [/kept nothing/.test(r.err), w.puts.length], [true, 25]);
    w = await ready(many(1)); let reads = 0; w.o.onCall = (m, p) => { if (w.puts.length && m === 'GET' && /^\/tasks\/\d+$/.test(p) && ++reads <= 2) throw off(); };
    r = await w.go(FNO); check('a look that fails twice: stopped, not called clean', [/could not be read/.test(r.err), w.events().some(x => x.event === 'checked')], [true, false]);
    r = await w.go(FNO); check('  and the next run checks it first', [r.err, r.r.landed, w.puts.length], [null, 1, 1]);
  }
  /* ---------- undo ---------- */
  {
    const rows = [row({ de: '07701' }), row({ typed: '07702' }), row({ de: '07703' })], w = await ready(rows), g = i => rows[i].asana_gid;
    let r = await w.go(FJO); check('New Jersey runs when New York has nothing to fill', [r.err, r.r && r.r.landed], [null, 3]);
    // the sync brought each in; one was then changed by hand, one lost its first zero
    rows.forEach((x, i) => { const y = w.rows[i], z = w.zip(g(i)), by = Object.assign({ Asana: z }, i === 1 ? { Matt: z } : {}); y.core.facts = { zip: { value: z, source: i === 1 ? 'Matt' : 'Asana', bySource: by } }; y.core.zip = z; });
    w.setZip(g(2), '07799', 'u1'); w.setZip(g(0), '7701');
    const log = w.logs(/^zip-fill-log/)[0], n0 = w.puts.length;
    w.up = true; r = await w.go('undo ' + log); check('undo refuses while the desktop app runs', [/is running/.test(r.err), w.puts.length], [true, n0]); w.up = false;
    w.o.conflict = 1; r = await w.go('undo ' + log);
    check('undo: clears ours (7701 is 07701), leaves the changed one', [r.err, [0, 1, 2].map(i => w.zip(g(i)))], [null, [null, null, '07799']]);
    check('undo: Asana\'s value goes; the next source shows, or none', [w.rows[0].core.zip === undefined, w.rows[0].core.facts, w.rows[1].core.zip, w.rows[1].core.facts.zip.bySource, w.rows[2].core.zip], [true, {}, '07702', { Matt: '07702' }, '07703']);
    check('undo: a note of what the listing shows now, only where it changed', w.changes.map(c => [c.table, c.property_id, c.old_value, c.new_value]), [['changes', rows[0].id, '07701', null]]);
    check('undo: its own count, and the permanent list stays', [w.count('zip-fill-undo-count.json'), w.count(), w.written().length], [2, 3, 3]);
    r = await w.go('undo ' + log); check('undo again: nothing left to clear', [r.err, w.puts.length], [null, n0 + 2]);
    check('undo wants a log of this script', [(await w.go('undo zip-fill-plan-x.json')).err, (await w.go('undo ../secret.jsonl')).err].map(e => /Name one of/.test(e)), [true, true]);
    const x = await ready([row({ de: '07701' })]); await x.go(FJO); const f = x.rows[0]; f.core.facts = { zip: { value: '07701', source: 'Asana', bySource: { Asana: '07701' } } }; f.core.zip = '07701';
    x.onLog = e => { if (e.event === 'written') throw new Error('the PC went off'); }; await x.go('undo ' + x.logs(/^zip-fill-log/)[0]); x.onLog = null;
    check('undo stopped after the clear: the listing still shows it', [x.zip(f.asana_gid), f.core.zip], [null, '07701']);
    r = await x.go('undo ' + x.logs(/^zip-fill-log/)[0]); check('  and undo again puts the listing right', [r.err, f.core.zip, x.puts.length], [null, undefined, 2]);
    const s = await ready(many(1)); await s.go(FNO); s.o.onPut = t => { s.o.onPut = null; t.followers.push({ gid: 'u9', name: 'Sam' }); s.story(t, 'follower_added', 'u1'); };
    const sl = 'undo ' + s.logs(/^zip-fill-log/)[0], sg = s.rows[0].asana_gid; r = await s.go(sl); const r2 = await s.go(sl);
    check('undo stopped by a new follower: it names --matt-saw, and stays stopped without it', [r, r2].map(z => [/^STOPPED/.test(z.err || ''), new RegExp('--matt-saw ' + sg).test(z.err || '')]), [[true, true], [true, true]]);
    r = await s.go(sl + ' --matt-saw ' + sg); check('  and takes --matt-saw', [r.err, s.zip(sg), s.puts.length], [null, null, 2]);
    // one that Asana never kept, and a teammate typed the same zip there afterwards
    const m = await ready(many(3)); m.o.failPut = k => { m.o.deaf = k === 1; return null; }; m.onLog = e => { if (e.event === 'written' && m.puts.length === 3) throw new Error('the PC went off'); };
    await m.go(FNO); m.onLog = null; m.o.failPut = null; m.setZip(m.rows[0].asana_gid, '10021', 'u1');
    r = await m.go('undo ' + m.logs(/^zip-fill-log/)[0]); check('undo leaves a zip that was checked and never landed, and clears one nobody checked', [r.err, m.rows.slice(0, 3).map(x => m.zip(x.asana_gid)), /1 left alone/.test(r.out)], [null, ['10021', null, null], true]);
    // an undo cancels the pass
    const u = await ready(many(12)); await u.go(FNO); await u.go('pass NYC open'); const ul = 'undo ' + u.logs(/^zip-fill-log/)[0];
    u.onLog = e => { if (e.event === 'writing') throw new Error('the PC went off'); }; await u.go(ul); u.onLog = null;
    r = await u.go('rest NYC open'); check('an undo cancels the group\'s pass, even one that stopped at once', [/run plan again/.test(r.err), u.puts.length], [true, 5]);
    r = await u.go(ul); check('  the undo goes on', [r.err, u.puts.length], [null, 10]);
    check('  the old trial counts for nothing', [/Not passed/.test((await u.go('pass NYC open')).err), /run plan again/.test((await u.go('rest NYC open')).err)], [true, true]);
    r = await u.go(FNO); check('  and nothing goes before a new plan', [/run plan again/.test(r.err || ''), u.puts.length], [true, 10]);
    await u.go('plan'); r = await u.go(FNO); const u2 = await u.go('pass NYC open'), u3 = await u.go('rest NYC open'); check('  a new trial of five, its pass, then the rest', [r.err, r.r.landed, u2.err, u3.err, u3.r.sent], [null, 5, null, null, 2]);
    {
      // a later group that had passed waits too: first and rest go by one rule
      const y = await ready(many(12).concat(many(8, { stage: 'Sold' }))); await y.go(FNO); await y.go('pass NYC open'); await y.go('first NYC closed'); await y.go('pass NYC closed'); const n = y.puts.length;
      const yl = 'undo ' + y.logs(/^zip-fill-log/).find(f => /-first-NYC-open/.test(f)); await y.go(yl); const m0 = y.puts.length, a = await y.go('rest NYC closed'), a2 = await y.go('first NYC completed');
      check('after an undo no group goes, passed or not, before a new plan', [n, [a, a2].map(z => /run plan again/.test(z.err || '')), y.puts.length], [10, [true, true], m0]);
      y.rows.forEach(x => { if (y.tasks[x.asana_gid]) x.asana.fields[ZIP] = y.zip(x.asana_gid); }); await y.go('plan'); const b = await y.go('rest NYC closed'); check('  with one, the later groups wait for the undone group\'s new pass', [/NYC open comes first/.test(b.err || ''), y.puts.length], [true, m0]);
      await y.go(FNO); await y.go('pass NYC open'); const e = await y.go('rest NYC closed'); check('  and then go on', [e.err, e.r && e.r.sent], [null, 3]);
    }
    {
      // whose zip is it? Only the app's own account, and nothing the workspace asked for, makes it ours
      const never = async then => { const y = await ready(many(1)), g = y.rows[0].asana_gid; y.onLog = e => { if (e.event === 'writing') throw new Error('the PC went off'); }; await y.go(FNO); y.onLog = null; then(y, g); const n = y.puts.length, q = await y.go('undo ' + y.logs(/^zip-fill-log/)[0]); return [q.err, y.puts.length - n, y.zip(g), new RegExp('For a person: .*' + g).test(q.out)]; };
      const left = [null, 0, '10021', true];
      check('a write that never left, and a teammate typed the same zip: undo leaves it', await never((y, g) => y.setZip(g, '10021', 'u1')), left);
      check('  the same when nobody is named, when there is no story, or when the workspace asked for that zip itself', [await never((y, g) => { y.setZip(g, '10021', 'u1'); y.tasks[g].stories.forEach(s => { s.created_by = null; }); }), await never((y, g) => y.setZip(g, '10021')),
        await never((y, g) => { y.setZip(g, '10021', 'app'); y.writes.push({ task_gid: g, field: 'zip', asana_field: ZIP, value: '10021', status: 'done', done_at: new Date(y.t).toISOString() }); })], [left, left, left]);
      const h = await ready(many(1)); await h.go(FNO); const hg = h.rows[0].asana_gid; h.setZip(hg, null, 'u1'); h.t += 36e5; h.setZip(hg, '10021', 'u1'); r = await h.go('undo ' + h.logs(/^zip-fill-log/)[0]); check('one that landed, then cleared and typed again by a teammate: left too', [r.err, h.zip(hg)], [null, '10021']);
      const k = await ready(many(1), { skew: 6e5 }); await k.go(FNO); r = await k.go('undo ' + k.logs(/^zip-fill-log/)[0]); check('ours, with Asana\'s clock behind: cleared', [r.err, k.zip(k.rows[0].asana_gid)], [null, null]);
    }
    const c = await ready(many(1)); await c.go(FNO); fs.writeFileSync(path.join(c.home, 'zip-fill-undo-count.json'), '{"day":"2026-12-22","n":100}');
    r = await c.go('undo ' + c.logs(/^zip-fill-log/)[0]); check('undo has its own hundred', [/used up/.test(r.err), c.puts.length], [true, 1]);
  }
  /* the command line */
  check('what it will not take', ['', 'fill', 'plan now', 'first', 'first NYC', 'first CT open', 'rest NYC all', 'pass NYC open --matt-saw 5', 'first NYC open --matt-saw', 'undo', 'rest NYC open --inbox-answered', 'plan --matt-saw 5', 'undo a.jsonl --matt-saw'].map(l => { try { Z.argsOf(l ? l.split(' ') : []); return l; } catch (e) { return null; } }).filter(Boolean), []);

  fs.rmSync(ROOT, { recursive: true, force: true });
  console.log(pass + ' passed' + (fail ? ', ' + fail + ' failed' : ''));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAIL (threw) ' + (e && e.stack || e)); process.exit(1); });
