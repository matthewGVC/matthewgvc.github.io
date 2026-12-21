/* the backfill planner (helper/backfill/plan.js) and the run-log reader (helper/backfill/logs.js),
   on made-up snapshots and rows only: no real names, no real addresses */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const PL = require('../helper/backfill/plan.js');
const L = require('../helper/backfill/logs.js');
let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : (fail++, console.log('FAIL ' + name + '\n  expected ' + JSON.stringify(want) + '\n  got      ' + JSON.stringify(got)));
}
const ok = (name, cond, info) => check(name + (cond ? '' : ' :: ' + JSON.stringify(info)), !!cond, true);

const NY = 'GVC - New York/Building Information', NJR = 'GVC - New Jersey/1. Residential Sales/1. Resale', NJRENT = 'GVC - New Jersey/Rentals';
const NJD = 'GVC - New Jersey/New Development', FLR = 'GVC - Florida/Resale', FLD = 'GVC - Florida/New Development';
const SEVEN = ['Co-op', 'Condo', 'Townhouse', 'Single Family Home', 'Land', 'Commercial', 'Multi-family'];

/* a snapshot: d(name, ...kids), a kid being a node or a folder name */
const d = (name, ...kids) => ({ name, id: null, files: 0, dirs: kids.map(k => typeof k === 'string' ? d(k) : k) });
const paper = name => ({ name, id: null, paperwork: true });
const loose = name => ({ name, id: null, paperwork: true, file: true });
function snap(map) { const roots = {}; Object.keys(map).forEach(k => { roots[k] = d(k, ...map[k]); }); return { at: 'test', roots }; }

const full = (o) => Object.assign({ 'Deal Side': 'List Side', 'Sale/Rent': 'For Sale', '📍 City/Hood': 'Testville', '📍 County': 'Testcounty',
  '📍 Zip': '00001', 'ℹ️ Property Type': ['Condo'] }, o || {});
let seq = 0;
/* a deal and its task: { name, market, folder, kind, place, created, fields, core, dev, hero } */
function deal(o) {
  const n = ++seq, id = o.id || 'p' + n, gid = o.gid || 'g' + n;
  const fields = o.fields || full();
  return {
    prop: { id, place_id: o.place || 'pl' + n, asana_gid: gid, asana: { name: o.name, fields }, market: o.market, kind: o.kind || 'sale', side: o.side || 'list',
      stage: 'Live', created_at: o.created || '2026-01-0' + (n % 9 + 1), core: o.core || {}, drive_folder: o.folder || null, photo_hero: o.hero || null,
      photo_order: o.order || null, dev_project_id: o.dev || null, label: o.name },
    task: { gid, name: o.name, kind: 'listing', fields, property_id: id }
  };
}
function input(o) {
  o = o || {};
  const deals = o.deals || [];
  return {
    props: deals.map(x => x.prop).concat(o.props || []), places: o.places || [], devs: o.devs || [], pitches: o.pitches || [], docs: o.docs || [],
    requests: o.requests || [], floorplans: o.floorplans || [], tasks: deals.map(x => x.task).concat(o.tasks || []), found: o.found || {},
    snapshot: o.snapshot || snap({}), de: o.de || [], propertyTypeOptions: o.options || SEVEN, hoodOptions: o.hoodOptions || null, overrides: o.overrides || {}, priorLogs: o.priorLogs || []
  };
}
const plan = i => PL.planBackfill(i);
const rowOf = (res, id) => res.rows.find(r => r.id === id);
const kinds = r => (r ? r.ops : []).map(o => o.op);
const opsOf = (r, kind) => (r ? r.ops : []).filter(o => o.op === kind);
const placeId = x => 'P:' + x.prop.place_id;

/* ---------------- names and the NYC unit ---------------- */
{
  const x = deal({ name: '400 E59 - 3H', market: 'NYC', folder: NY + '/400 E59/3H' });
  const res = plan(input({ deals: [x], snapshot: snap({ [NY]: [d('400 E59', d('3H', 'Photos', 'Floorplan'))] }) }));
  check('an NYC unit already right has no row ops', rowOf(res, placeId(x)), undefined);
}
{
  const x = deal({ name: '400 E59 - 3H', market: 'NYC', folder: NY + '/400 E59' });
  let res = plan(input({ deals: [x], snapshot: snap({ [NY]: [d('400 E59', d('3H', 'Photos'))] }) }));
  check('a building folder stored as the place folder is only repointed', rowOf(res, placeId(x)).ops,
    [{ op: 'db-folder', table: 'properties', id: x.prop.id, from: NY + '/400 E59', to: NY + '/400 E59/3H', repoint: true }]);
  res = plan(input({ deals: [x], snapshot: snap({ [NY]: [d('400 E59', d('5A'))] }) }));
  const r = rowOf(res, placeId(x));
  check('no unit folder: no op', r.ops, []);
  ok('no unit folder: a question', r.questions.some(q => /^No folder 3H inside /.test(q)), r.questions);
}
{
  const x = deal({ name: '565 WEA - 10E', market: 'NYC', folder: NY + '/565 WEA/10E/2026 Sale' });
  const tree = () => d('10E', d('2026 Sale', d('Photos', 'Edited')), d('2016 Purchase', d('Photos')));
  let res = plan(input({ deals: [x], snapshot: snap({ [NY]: [d('565 WEA', tree())] }) }));
  let r = rowOf(res, placeId(x));
  ok('a year folder is kept: no op on either year folder', r.ops.every(o => !/(2026 Sale|2016 Purchase)$/.test(o.from || o.to || '')), r.ops);
  check('a year folder is kept: Photos/Edited inside 2026 Sale renamed', opsOf(r, 'rename'),
    [{ op: 'rename', from: NY + '/565 WEA/10E/2026 Sale/Photos/Edited', to: NY + '/565 WEA/10E/2026 Sale/Photos/2 Edits' }]);
  check('a year folder is kept: db-paths for that deal', opsOf(r, 'db-paths'),
    [{ op: 'db-paths', propertyId: x.prop.id, jobFolder: NY + '/565 WEA/10E/2026 Sale', map: [['Photos/Edited/', 'Photos/2 Edits/']] }]);
  check('a year folder inside a building\'s unit is read', kinds(r), ['rename', 'db-paths']);

  // a listing's own year folder (D166): the place is the unit, and nothing is moved
  const z = deal({ name: '565 WEA - 10E', market: 'NYC', folder: NY + '/565 WEA/10E/2026 listing' });
  res = plan(input({ deals: [z], snapshot: snap({ [NY]: [d('565 WEA', d('10E', d('2026 listing', d('Photos'))))] }) }));
  check('a listing folder is kept: no op', (rowOf(res, placeId(z)) || { ops: [] }).ops, []);
  // the building's name is not the rule: its B: row rewrites drive_folder, keeping /2026 Sale
  const y = deal({ name: '565 WEA - 10E', market: 'NYC', folder: NY + '/565 West End Ave/10E/2026 Sale' });
  res = plan(input({ deals: [y], snapshot: snap({ [NY]: [d('565 West End Ave', tree())] }) }));
  const b = rowOf(res, 'B:565 West End Ave');
  check('a building rename above a year folder', b.ops, [
    { op: 'rename', from: NY + '/565 West End Ave', to: NY + '/565 WEA' },
    { op: 'db-folder', table: 'properties', id: y.prop.id, from: NY + '/565 West End Ave/10E/2026 Sale', to: NY + '/565 WEA/10E/2026 Sale' }]);
  r = rowOf(res, placeId(y));
  check('the P: row under it is written in the new building name', opsOf(r, 'rename').map(o => o.from), [NY + '/565 WEA/10E/2026 Sale/Photos/Edited']);
  check('and waits for the B: row', r.after, 'B:565 West End Ave');
  check('and has no db-folder of its own', opsOf(r, 'db-folder'), []);
}

/* ---------------- NJ towns and places ---------------- */
{
  const x = deal({ name: '12 Elm Rd', market: 'NJ', folder: NJR + '/Elsewhere/12 Elm Rd', fields: full({ '📍 City/Hood': 'Wall' }) });
  const s = snap({ [NJR]: [d('Wall Township'), d('Point Pleasant'), d('Elsewhere', d('12 Elm Rd'))] });
  let r = rowOf(plan(input({ deals: [x], snapshot: s })), placeId(x));
  check('a town folder by another name is a question: no op', r.ops, []);
  ok('a town folder by another name is a question', r.questions.indexOf('No town folder Wall: is it Wall Township?') !== -1, r.questions);
  r = rowOf(plan(input({ deals: [x], snapshot: s, overrides: { [placeId(x)]: { townFolder: 'Wall Township' } } })), placeId(x));
  check('townFolder Wall Township: the move', r.ops.slice(0, 1), [{ op: 'move', from: NJR + '/Elsewhere/12 Elm Rd', to: NJR + '/Wall Township/12 Elm Rd' }]);
  check('townFolder Wall Township: then db-folder', kinds(r), ['move', 'db-folder']);
  ok("a correction says so", r.inside.indexOf("Matt's correction used") !== -1, r.inside);
  r = rowOf(plan(input({ deals: [x], snapshot: s, overrides: { [placeId(x)]: { townFolder: 'Wall' } } })), placeId(x));
  check('townFolder Wall (absent): mkdir then the move', r.ops.slice(0, 2),
    [{ op: 'mkdir', path: NJR + '/Wall' }, { op: 'move', from: NJR + '/Elsewhere/12 Elm Rd', to: NJR + '/Wall/12 Elm Rd' }]);
  check('townFolder Wall: one mkdir', kinds(r), ['mkdir', 'move', 'db-folder']);
  const nt = deal({ name: '12 Elm Rd', market: 'NJ', folder: NJR + '/Elsewhere/12 Elm Rd', fields: full({ '📍 City/Hood': null }) });
  r = rowOf(plan(input({ deals: [nt], snapshot: s })), placeId(nt));
  ok('an NJ resale with no town is a question', r.questions.indexOf('No town in City/Hood') !== -1, r.questions);
}
{
  const x = deal({ name: '12 Elm Rd', market: 'NJ', folder: NJR + '/Colts Neck/12 Elm Rd, Colts Neck NJ', fields: full({ '📍 City/Hood': 'Colts Neck' }) });
  const s = snap({ [NJR]: [d('Colts Neck', d('12 Elm Rd, Colts Neck NJ', 'Photos'))] });
  const r = rowOf(plan(input({ deals: [x], snapshot: s })), placeId(x));
  check('an NJ place folder is renamed', r.ops, [
    { op: 'rename', from: NJR + '/Colts Neck/12 Elm Rd, Colts Neck NJ', to: NJR + '/Colts Neck/12 Elm Rd' },
    { op: 'db-folder', table: 'properties', id: x.prop.id, from: NJR + '/Colts Neck/12 Elm Rd, Colts Neck NJ', to: NJR + '/Colts Neck/12 Elm Rd' }]);
  ok('check is 10 hex characters', /^[0-9a-f]{10}$/.test(r.check), r.check);
  check('check is the hash of the ops', r.check, PL.hash(r.ops));
  const r2 = rowOf(plan(input({ deals: [x], snapshot: s, overrides: { [placeId(x)]: { folder: NJR + '/Colts Neck/12 Elm Rd A' } } })), placeId(x));
  ok('check changes when an op changes', r2.check !== r.check && /^[0-9a-f]{10}$/.test(r2.check), [r.check, r2.check]);
  check('an override folder is used', r2.ops[0], { op: 'rename', from: NJR + '/Colts Neck/12 Elm Rd, Colts Neck NJ', to: NJR + '/Colts Neck/12 Elm Rd A' });
  check('a place-folder move alone adds no db-paths', opsOf(r, 'db-paths'), []);
  const lower = deal({ name: '12 Elm Rd', market: 'NJ', folder: NJR + '/colts neck/12 Elm Rd', fields: full({ '📍 City/Hood': 'Colts Neck' }) });
  check('a stored path in another case is no rename', rowOf(plan(input({ deals: [lower], snapshot: snap({ [NJR]: [d('Colts Neck', d('12 Elm Rd'))] }) })), placeId(lower)), undefined);
  const caseOnly = deal({ name: '12 Elm Rd', market: 'NJ', folder: NJR + '/Colts Neck/12 elm rd', fields: full({ '📍 City/Hood': 'Colts Neck' }) });
  check('a case-only difference is a rename, never a merge', kinds(rowOf(plan(input({ deals: [caseOnly], snapshot: snap({ [NJR]: [d('Colts Neck', d('12 elm rd'))] }) })), placeId(caseOnly))), ['rename', 'db-folder']);
}
{
  const x = deal({ name: '12 Deal Rd - 5J', market: 'NJ', folder: NJR + '/Asbury/12 Deal Rd, 5J', fields: full({ '📍 City/Hood': 'Asbury' }) });
  const r = rowOf(plan(input({ deals: [x], snapshot: snap({ [NJR]: [d('Asbury', d('12 Deal Rd, 5J', 'Photos'))] }) })), placeId(x));
  check('a place folder named with Deal is a place', r.ops[0], { op: 'rename', from: NJR + '/Asbury/12 Deal Rd, 5J', to: NJR + '/Asbury/12 Deal Rd - 5J' });
}
{
  const x = deal({ name: '12 Elm Rd', market: 'NJ', folder: NJR + '/Colts Neck/12 Elm Rd', fields: full({ '📍 City/Hood': 'Colts Neck' }) });
  const r = rowOf(plan(input({ deals: [x], snapshot: snap({ [NJR]: [d('Colts Neck', d('12 Elm Rd', d('Photos', 'Edited', 'Edits')))] }) })), placeId(x));
  const base = NJR + '/Colts Neck/12 Elm Rd/Photos/';
  check('inside: Photos\\Edited and Photos\\Edits', r.ops, [
    { op: 'rename', from: base + 'Edited', to: base + '2 Edits' },
    { op: 'merge', from: base + 'Edits', to: base + '2 Edits' },
    { op: 'db-paths', propertyId: x.prop.id, jobFolder: NJR + '/Colts Neck/12 Elm Rd', map: [['Photos/Edited/', 'Photos/2 Edits/'], ['Photos/Edits/', 'Photos/2 Edits/']] }]);
}
{
  const now = NJR + '/Colts Neck/12 Elm Rd, Colts Neck NJ', want = NJR + '/Colts Neck/12 Elm Rd';
  const x = deal({ name: '12 Elm Rd', market: 'NJ', folder: now, fields: full({ '📍 City/Hood': 'Colts Neck' }) });
  let r = rowOf(plan(input({ deals: [x], snapshot: snap({ [NJR]: [d('Colts Neck', d('12 Elm Rd, Colts Neck NJ', 'Photos'), d('12 Elm Rd', 'Photos'))] }) })), placeId(x));
  check('a place merge with shared children: no ops', r.ops, []);
  ok('a place merge with shared children is a question', r.questions.indexOf('These folders become one: Photos in both') !== -1, r.questions);
  r = rowOf(plan(input({ deals: [x], snapshot: snap({ [NJR]: [d('Colts Neck', d('12 Elm Rd, Colts Neck NJ', 'Pictures'), d('12 Elm Rd', 'Photos'))] }) })), placeId(x));
  check('a place merge with no shared names', r.ops, [
    { op: 'merge', from: now, to: want },
    { op: 'merge', from: want + '/Pictures', to: want + '/Photos' },
    { op: 'db-folder', table: 'properties', id: x.prop.id, from: now, to: want, repoint: true },
    { op: 'db-paths', propertyId: x.prop.id, jobFolder: want, map: [['Pictures/', 'Photos/']] }]);
  ok('a merge row carries its question', r.questions.some(q => /^These folders become one/.test(q)), r.questions);
}
{
  const x = deal({ name: '12 Elm Rd', market: 'NJ', folder: NJR + '/Rumson/12 Elm Road', fields: full({ '📍 City/Hood': 'Colts Neck' }) });
  const r = rowOf(plan(input({ deals: [x], snapshot: snap({ [NJR]: [d('Rumson', d('12 Elm Road', d('Photos', 'Edited'))), d('Colts Neck')] }) })), placeId(x));
  const want = NJR + '/Colts Neck/12 Elm Rd';
  check('op order', r.ops, [
    { op: 'move', from: NJR + '/Rumson/12 Elm Road', to: want },
    { op: 'rename', from: want + '/Photos/Edited', to: want + '/Photos/2 Edits' },
    { op: 'db-folder', table: 'properties', id: x.prop.id, from: NJR + '/Rumson/12 Elm Road', to: want },
    { op: 'db-paths', propertyId: x.prop.id, jobFolder: want, map: [['Photos/Edited/', 'Photos/2 Edits/']] }]);
}
{
  const now = NJR + '/Colts Neck/12 Elm Rd, Colts Neck NJ', want = NJR + '/Colts Neck/12 Elm Rd';
  const x = deal({ name: '12 Elm Rd', market: 'NJ', folder: now, hero: 'Photos/Edited/a.jpg', fields: full({ '📍 City/Hood': 'Colts Neck' }) });
  const logs = [{ at: '2026-11-10T10:00:00Z', row: placeId(x), op: 'rename', state: 'start', from: now, to: want },
    { at: '2026-11-10T10:00:01Z', row: placeId(x), op: 'rename', state: 'done', from: now, to: want }];
  let r = rowOf(plan(input({ deals: [x], priorLogs: logs, snapshot: snap({ [NJR]: [d('Colts Neck', d('12 Elm Rd', d('Photos', '2 Edits')))] }) })), placeId(x));
  check('a row stopped after its move gets its db ops', r.ops, [
    { op: 'db-folder', table: 'properties', id: x.prop.id, from: now, to: want, repoint: true },
    { op: 'db-paths', propertyId: x.prop.id, jobFolder: want, map: [['Photos/Edited/', 'Photos/2 Edits/']] }]);
  r = rowOf(plan(input({ deals: [x], snapshot: snap({ [NJR]: [d('Colts Neck')] }) })), placeId(x));
  check('a stored folder that is gone, and nothing at the rule: no op', r.ops, []);
  ok('a stored folder that is gone is a question', r.questions.indexOf('The stored folder is gone: ' + now) !== -1, r.questions);
  const y = deal({ name: '12 Elm Rd', market: 'NJ', folder: want, hero: 'Photos/Edited/a.jpg', fields: full({ '📍 City/Hood': 'Colts Neck' }) });
  r = rowOf(plan(input({ deals: [y], snapshot: snap({ [NJR]: [d('Colts Neck', d('12 Elm Rd', 'Photos'))] }) })), placeId(y));
  ok('a stored path that points nowhere is a question', r.questions.indexOf('Stored path points nowhere: Photos/Edited/a.jpg') !== -1, r.questions);
  check('and no op', r.ops, []);
}
{
  const x = deal({ name: '12 Elm Rd', market: 'NJ', folder: NJR + '/Colts Neck/12 Elm Rd', fields: full({ '📍 City/Hood': 'Colts Neck' }) });
  const tree = d('12 Elm Rd', d('Pictures', 'Edited', 'Web'), d('Floorplans', 'Unbranded', 'Branded'));
  const r = rowOf(plan(input({ deals: [x], snapshot: snap({ [NJR]: [d('Colts Neck', tree)] }) })), placeId(x));
  const b = NJR + '/Colts Neck/12 Elm Rd/';
  check('children of a renamed parent', r.ops.filter(o => o.op !== 'db-paths'), [
    { op: 'rename', from: b + 'Floorplans', to: b + 'Floorplan' },
    { op: 'rename', from: b + 'Pictures', to: b + 'Photos' },
    { op: 'rename', from: b + 'Photos/Edited', to: b + 'Photos/2 Edits' }]);
  check('children of a renamed parent: the db-paths map', opsOf(r, 'db-paths')[0].map,
    [['Pictures/Edited/', 'Photos/2 Edits/'], ['Floorplans/', 'Floorplan/'], ['Pictures/', 'Photos/']]);
}
{
  const at = NJR + '/Colts Neck/12 Elm Rd';
  const x = deal({ name: '12 Elm Rd', market: 'NJ', folder: at, fields: full({ '📍 City/Hood': 'Colts Neck' }) });
  const go = tree => rowOf(plan(input({ deals: [x], snapshot: snap({ [NJR]: [d('Colts Neck', tree)] }) })), placeId(x));
  let r = go(d('12 Elm Rd', d('Marketing', 'Showsheet'), 'Showsheet'));
  check('Marketing\\Showsheet beside a top Showsheet: merge', r.ops[0], { op: 'merge', from: at + '/Marketing/Showsheet', to: at + '/Showsheet' });
  check('the row ends its Drive ops with rmdir-if-empty on Marketing', r.ops.filter(o => o.op !== 'db-paths').pop(), { op: 'rmdir-if-empty', path: at + '/Marketing' });
  r = go(d('12 Elm Rd', d('Marketing', 'Brochures')));
  check('Marketing\\Brochures alone: move to Brochure', r.ops[0], { op: 'move', from: at + '/Marketing/Brochures', to: at + '/Brochure', deep: true });
  r = go(d('12 Elm Rd', d('Marketing', paper('Docs'))));
  check('Marketing\\Docs: no row', r, undefined);
  r = go(d('12 Elm Rd', d('Marketing', paper('Docs'), 'Brochures', 'Social'), 'Misc'));
  ok('Marketing\\Docs is not named in inside', !r.inside.some(x => /Docs/.test(x)), r.inside);
  ok('a folder not in the table stays', r.inside.indexOf('stays: Misc') !== -1 && r.inside.indexOf('stays: Marketing/Social') !== -1, r.inside);
  r = go(d('12 Elm Rd', d('Marketing', 'Showsheet'), 'Show Sheet'));
  check('an earlier rename to Showsheet makes the Marketing move a merge', r.ops.slice(0, 2).map(o => o.op), ['rename', 'merge']);
}

/* ---------------- fields ---------------- */
{
  const go = (fields, extra) => {
    const x = deal(Object.assign({ name: '400 E59 - 3H', market: 'NYC', folder: NY + '/400 E59/3H', fields }, extra || {}));
    const res = plan(input({ deals: [x], snapshot: snap({ [NY]: [d('400 E59', d('3H'))] }), de: extra && extra.de, options: extra && extra.options }));
    return rowOf(res, placeId(x));
  };
  let r = go(full({ 'ℹ️ Property Type': ['Co-op', 'Residential', 'Resale'] }));
  check('Property Type [Co-op, Residential, Resale]: one type plus tags is left alone', r, undefined);
  r = go(full({ 'ℹ️ Property Type': ['Co-op', 'Condo', 'Resale'] }), { de: [{ raw: { street: '400 E 59TH ST', unit: '3H', propertyLabel: 'Condo' } }] });
  check('two of the seven: Elliman picks one', opsOf(r, 'asana-field').map(o => [o.field, o.value]), [['ℹ️ Property Type', 'Condo']]);
  ok('the fields line', r.fields.indexOf('Property Type: Condo') !== -1, r.fields);
  r = go(full({ 'ℹ️ Property Type': ['Co-op'] }));
  check('already [Co-op]: no row', r, undefined);
  {
    const xs = deal({ name: '400 E59 - 3H', market: 'NYC', folder: NY + '/400 E59/3H', fields: full({ 'ℹ️ Property Type': ['Co-op'] }) });
    const sid = placeId(xs);
    const sres = plan(input({ deals: [xs], snapshot: snap({ [NY]: [d('400 E59', d('3H'))] }), overrides: { [sid]: { propertyType: 'Co-op' } } }));
    check('a row settled by its correction stays in the plan, with nothing to do', [!!rowOf(sres, sid), (rowOf(sres, sid) || {}).ops], [true, []]);
  }
  const condo = [{ raw: { street: '400 E 59TH ST', unit: '3H', propertyLabel: 'Condo' } }];
  r = go(full({ 'ℹ️ Property Type': ['Residential'] }), { de: condo });
  check('[Residential] with Elliman Condo -> Condo', opsOf(r, 'asana-field').map(o => o.value), ['Condo']);
  r = go(full({ 'ℹ️ Property Type': ['Residential'] }));
  check('neither: no op', r.ops, []);
  ok('neither: a question', r.questions.indexOf('Property Type?') !== -1, r.questions);
  r = go(full({ 'ℹ️ Property Type': null }), { de: [{ raw: { street: '400 E 59TH ST', unit: '3H', propertyLabel: 'Single Family Townhouse' } }] });
  check('Property Type from Elliman by address', opsOf(r, 'asana-field').map(o => o.value), ['Townhouse']);
  r = go(full({ '📍 Zip': null }), { core: { zip: '10022' } });
  check('Zip filled when Asana\'s is empty', opsOf(r, 'asana-field'), [{ op: 'asana-field', gid: r.tasks[0], field: '📍 Zip', value: '10022' }]);
  r = go(full({ '📍 Zip': '10021' }), { core: { zip: '10022' } });
  check('Zip left when Asana has one', r, undefined);
  const f = full({ 'ℹ️ Property Type': ['Residential'] }); delete f['📍 County'];
  r = go(f, { core: { county: 'New York' }, de: condo });
  check('no County field: no County op', opsOf(r, 'asana-field').map(o => o.field), ['ℹ️ Property Type']);
  ok('no County field: the inside line', r.inside.indexOf('The task has no County field') !== -1, r.inside);
  r = go(full({ 'ℹ️ Property Type': ['Residential'] }), { de: [{ raw: { street: '400 E 59TH ST', unit: '3H', propertyLabel: 'Multi Family' } }], options: SEVEN.filter(x => x !== 'Multi-family') });
  check('a Property Type Asana lacks: no op', opsOf(r, 'asana-field'), []);
  ok('a Property Type Asana lacks is a question', r.questions.indexOf("Asana's Property Type has no Multi-family: add it in Asana, then run plan again") !== -1, r.questions);
  r = go(full({ '📍 City/Hood': null }), { place: 'plX' });
  const res2 = plan(input({ deals: [deal({ name: '400 E59 - 3H', market: 'NYC', folder: NY + '/400 E59/3H', place: 'plY', fields: full({ '📍 City/Hood': null }) })],
    places: [{ id: 'plY', town: 'Midtown', market: 'NYC' }], snapshot: snap({ [NY]: [d('400 E59', d('3H'))] }) }));
  check('City/Hood from the place\'s town', opsOf(rowOf(res2, 'P:plY'), 'asana-field').map(o => [o.field, o.value]), [['📍 City/Hood', 'Midtown']]);
  const res3 = plan(input({ deals: [deal({ name: '400 E59 - 3H', market: 'NYC', folder: NY + '/400 E59/3H', place: 'plY', fields: full({ '📍 City/Hood': null }) })],
    places: [{ id: 'plY', town: 'Midtown', market: 'NYC' }], snapshot: snap({ [NY]: [d('400 E59', d('3H'))] }), hoodOptions: ['Chelsea'] }));
  check('a City/Hood fill Asana has no choice for: no op', opsOf(rowOf(res3, 'P:plY'), 'asana-field').filter(o => o.field === '📍 City/Hood'), []);
  ok('a City/Hood fill Asana has no choice for is a question', rowOf(res3, 'P:plY').questions.indexOf("Asana's City/Hood has no Midtown: add it in Asana, then run plan again") !== -1, rowOf(res3, 'P:plY').questions);
}

/* ---------------- names ---------------- */
{
  const x = deal({ name: '5801 N Ocean Blvd #204', market: 'FL', folder: FLR + '/5801 N Ocean Blvd 204' });
  const r = rowOf(plan(input({ deals: [x], snapshot: snap({ [FLR]: [d('5801 N Ocean Blvd 204')] }) })), placeId(x));
  check('a name the rule can\'t read: no ops', r.ops, []);
  ok('a name the rule can\'t read is a question', r.questions.some(q => /^The name can't be read: /.test(q)), r.questions);
  const y = deal({ name: 'Buyer - 12 Test Rd', market: 'NJ' });
  ok('a name with Buyer is a question', rowOf(plan(input({ deals: [y] })), placeId(y)).questions.some(q => /^The name can't be read/.test(q)));
  const z = deal({ name: 'Twelve Elm', market: 'NJ', fields: full({ '📍 City/Hood': 'Colts Neck' }) });
  const r2 = rowOf(plan(input({ deals: [z], overrides: { [placeId(z)]: { name: '12 Elm Rd' } } })), placeId(z));
  check('an override name is used when sure', opsOf(r2, 'asana-name').map(o => [o.from, o.to]), [['Twelve Elm', '12 Elm Rd']]);
  const r3 = rowOf(plan(input({ deals: [z], overrides: { [placeId(z)]: { name: 'Twelve Elm Street, NJ' } } })), placeId(z));
  ok('an override name not sure is a question', r3.questions.some(q => /^Matt's name can't be read/.test(q)) && !r3.ops.length, r3);
  // the newest list-side task wins, (Rental) per task
  const a = deal({ name: '12 Elm Road', market: 'NJ', place: 'plE', created: '2025-01-01', fields: full({ '📍 City/Hood': 'Colts Neck' }) });
  const b = deal({ name: '12 Elm Rd (Rental)', market: 'NJ', place: 'plE', kind: 'rental', created: '2026-03-01', fields: full({ '📍 City/Hood': 'Colts Neck', 'Sale/Rent': 'For Rent' }) });
  const r4 = rowOf(plan(input({ deals: [a, b] })), 'P:plE');
  check('the newest deal wins, (Rental) per task', opsOf(r4, 'asana-name').map(o => [o.gid, o.to]), [[a.task.gid, '12 Elm Rd']]);
  // City/Hood is a choice field: a town it has no choice for stops the rename (12-02 run, 537 Prospect Ave)
  const lh = deal({ name: '537 Prospect Ave, Laurence Harbor', market: 'NJ', place: 'plL', fields: full({ '📍 City/Hood': null }) });
  const r5 = rowOf(plan(input({ deals: [lh], hoodOptions: ['Testville', 'Colts Neck'] })), 'P:plL');
  check('a town City/Hood has no choice for: no Asana op', r5.ops.filter(o => /^asana-/.test(o.op)), []);
  ok('a town City/Hood has no choice for is a question', r5.questions.indexOf("Asana's City/Hood has no Laurence Harbor: add it in Asana, then run plan again") !== -1, r5.questions);
  const r6 = rowOf(plan(input({ deals: [lh], hoodOptions: ['Testville', 'Laurence Harbor'] })), 'P:plL');
  check('a town City/Hood has: the rename carries it', opsOf(r6, 'asana-name').map(o => [o.to, o.town]), [['537 Prospect Ave', 'Laurence Harbor']]);
}

/* ---------------- T: rows ---------------- */
{
  const t = (gid, name, f) => ({ gid, name, kind: 'listing', market: 'NJ', fields: full(f), property_id: null });
  const tasks = [t('t1', '12 Test Road', { 'Deal Side': 'List Side' }), t('t2', '14 Test Road', { 'Deal Side': 'Landlord', 'Sale/Rent': 'For Rent' }),
    t('t3', '16 Test Road', { 'Deal Side': null }), t('t4', '18 Test Road', { 'Deal Side': 'Buy Side' }), t('t5', '20 Test Road', { 'Deal Side': 'Tenant' }),
    t('t6', '22 Test Road', { 'Deal Side': 'Direct' }), t('t7', '24 Test Road', { 'Deal Side': 'List Side', 'Sale/Rent': 'For Sale or Rent' }),
    t('t10', '26 Test Road', { 'Deal Side': 'Both Sides' })];
  const res = plan(input({ tasks }));
  check('T: rows by Deal Side', res.rows.filter(r => r.kind === 'task').map(r => r.id), ['T:t1', 'T:t10', 'T:t2', 'T:t3', 'T:t6', 'T:t7']);   // Direct and Both Sides are ours (decision 46, Matt 2026-12-11)
  check('List Side: renamed', opsOf(rowOf(res, 'T:t1'), 'asana-name')[0].to, '12 Test Rd');
  check('Landlord is a rental', opsOf(rowOf(res, 'T:t2'), 'asana-name')[0].to, '14 Test Rd (Rental)');
  check('blank: a question-only row', [rowOf(res, 'T:t3').questions, rowOf(res, 'T:t3').ops], [['List side or buy side?'], []]);
  check('For Sale or Rent with no price is not a rental', opsOf(rowOf(res, 'T:t7'), 'asana-name')[0].to, '24 Test Rd');
  // the live rule (assets/js/asana-map.js): For Sale or Rent under $100,000 is a monthly rent; Deal Side never decides
  const live = plan(input({ tasks: [t('t11', '28 Test Road', { 'Deal Side': 'List Side', 'Sale/Rent': 'For Sale or Rent', '💵 Current Price': 17000 }),
    t('t12', '30 Test Road', { 'Deal Side': 'Landlord', 'Sale/Rent': 'For Sale' }), t('t13', '32 Test Road', { 'Deal Side': 'List Side', 'Sale/Rent': 'For Sale or Rent', '💵 Current Price': 2500000 })] }));
  check('For Sale or Rent under $100,000 is a rental', opsOf(rowOf(live, 'T:t11'), 'asana-name')[0].to, '28 Test Rd (Rental)');
  check('Deal Side Landlord alone is not a rental', opsOf(rowOf(live, 'T:t12'), 'asana-name')[0].to, '30 Test Rd');
  check('For Sale or Rent at a sale price is not a rental', opsOf(rowOf(live, 'T:t13'), 'asana-name')[0].to, '32 Test Rd');
  const res2 = plan(input({ tasks, overrides: { 'T:t3': { type: 'list' } } }));
  check('blank answered list: renamed', opsOf(rowOf(res2, 'T:t3'), 'asana-name')[0].to, '16 Test Rd');
  check('blank answered buy: no row', rowOf(plan(input({ tasks, overrides: { 'T:t3': { type: 'buy' } } })), 'T:t3'), undefined);
  ok('an ignored task still makes a row', rowOf(plan(input({ tasks: [Object.assign(t('t8', '30 Test Road', {}), { ignored: true })] })), 'T:t8'));
}
{
  const task = { gid: 't9', name: '1050 Fifth - 2E', kind: 'listing', market: 'NYC', fields: full({ '🛜 Google Drive Link': null }), property_id: null };
  const s = snap({ [NY]: [d('1050 Fifth Ave', d('2E', 'Pictures'))] });
  let res = plan(input({ tasks: [task], found: { t9: NY + '/1050 Fifth Ave/2E' }, snapshot: s }));
  let r = rowOf(res, 'T:t9');
  ok("a no-deal task's folder found by address: inside says so", r.inside.indexOf('Folder found by address') !== -1, r.inside);
  check('and the ops use it (under the building\'s new name)', r.ops, [{ op: 'rename', from: NY + '/1050 Fifth/2E/Pictures', to: NY + '/1050 Fifth/2E/Photos' }]);
  check('after the building row', r.after, 'B:1050 Fifth Ave');
  res = plan(input({ tasks: [task], found: { t9: null }, snapshot: s }));
  check('found null: no folder, no row', rowOf(res, 'T:t9'), undefined);
  // a Drive link names the folder through the snapshot's ids
  const s2 = snap({ [NY]: [d('1050 Fifth', Object.assign(d('2E', 'Pictures'), { id: 'driveid0002E' }))] });
  const linked = Object.assign({}, task, { gid: 't10', fields: full({ '🛜 Google Drive Link': 'https://drive.google.com/drive/folders/driveid0002E' }) });
  r = rowOf(plan(input({ tasks: [linked], snapshot: s2 })), 'T:t10');
  check('a task\'s Drive link names its folder', r.ops, [{ op: 'rename', from: NY + '/1050 Fifth/2E/Pictures', to: NY + '/1050 Fifth/2E/Photos' }]);
}

/* ---------------- NYC buildings ---------------- */
{
  const x = deal({ name: '135 E83 - 4A', market: 'NYC', folder: NY + '/135 East 83/#4A' });
  let res = plan(input({ deals: [x], snapshot: snap({ [NY]: [d('135 East 83', '#4A'), d('148 E24 - 15C'), d('35 E76 - Carlyle'), d('00 Templates'), d('Archive Stuff')] }) }));
  check('an NYC building folder: rename', rowOf(res, 'B:135 East 83').ops, [
    { op: 'rename', from: NY + '/135 East 83', to: NY + '/135 E83' },
    { op: 'db-folder', table: 'properties', id: x.prop.id, from: NY + '/135 East 83/#4A', to: NY + '/135 E83/#4A' }]);
  ok('a unit in a building folder\'s name is a question', rowOf(res, 'B:148 E24 - 15C').questions[0].startsWith("A unit or a nickname in a building folder's name"));
  ok('a nickname too', rowOf(res, 'B:35 E76 - Carlyle').questions.length === 1 && !rowOf(res, 'B:35 E76 - Carlyle').ops.length);
  check('00 Templates and a name with no number: no row', [rowOf(res, 'B:00 Templates'), rowOf(res, 'B:Archive Stuff')], [undefined, undefined]);
  const p = rowOf(res, placeId(x));
  check('a P: row moving into 135 E83 waits for its building', p.after, 'B:135 East 83');
  check('and is written in the new name', p.ops.slice(0, 1), [{ op: 'rename', from: NY + '/135 E83/#4A', to: NY + '/135 E83/4A' }]);
  res = plan(input({ snapshot: snap({ [NY]: [d('135 E83'), d('135 East 83')] }) }));
  const m = rowOf(res, 'B:135 East 83');
  check('two folders wanting one name: a merge', m.ops, [{ op: 'merge', from: NY + '/135 East 83', to: NY + '/135 E83' }]);
  ok('with the question', m.questions[0].startsWith('These folders become one'));
  check('after the target\'s row', m.after, 'B:135 E83');
  check('the target already right has no row', rowOf(res, 'B:135 E83'), undefined);
  const y = deal({ name: '140 E83 - 2A', market: 'NYC', folder: NY + '/140 East 83rd St/2A' });
  res = plan(input({ deals: [y], snapshot: snap({ [NY]: [d('140 East 83rd St', '2A'), d('140 E 83 Street')] }) }));
  check('neither on the rule: the first by name order is the target', [rowOf(res, 'B:140 E 83 Street').ops[0].op, rowOf(res, 'B:140 East 83rd St').ops[0].op, rowOf(res, 'B:140 East 83rd St').after],
    ['rename', 'merge', 'B:140 E 83 Street']);
  check('a P: row under a merged building waits on the merge', rowOf(res, placeId(y)), undefined);
  const z = deal({ name: '35 E76 - 5A', market: 'NYC', folder: NY + '/35 E76 - Carlyle/5A' });
  const rz = rowOf(plan(input({ deals: [z], snapshot: snap({ [NY]: [d('35 E76 - Carlyle', '5A')] }) })), placeId(z));
  ok('a P: row in an unsure building is a question', rz.questions.some(q => /^Its building folder is a question first/.test(q)) && !rz.ops.length, rz);
}

/* ---------------- drives ---------------- */
{
  const x = deal({ name: '12 Elm Rd', market: 'NJ', folder: FLR + '/12 Elm Rd', fields: full({ '📍 City/Hood': 'Colts Neck' }) });
  let r = rowOf(plan(input({ deals: [x], snapshot: snap({ [NJR]: [d('Colts Neck')], [FLR]: [d('12 Elm Rd')] }) })), placeId(x));
  check('a folder on another drive: no op', r.ops, []);
  ok('a folder on another drive is a question', r.questions.some(q => /^On another shared drive/.test(q)), r.questions);
  const y = deal({ name: '12 Elm Rd', market: 'NJ', folder: 'South Street Development Docs/1. Projects/12 Elm Rd', fields: full({ '📍 City/Hood': 'Colts Neck' }) });
  r = rowOf(plan(input({ deals: [y], snapshot: snap({ [NJR]: [d('Colts Neck')] }) })), placeId(y));
  check('an SSDG folder is never an op', [r.ops, r.questions], [[], ['In SSDG: read-only']]);
  const dv = { id: 'dvS', label: 'Test SSDG Dev', drive_folder: 'South Street Development Docs/1. Projects/Test', market: 'NJ' };
  check('an SSDG development is question-only', [rowOf(plan(input({ devs: [dv] })), 'D:dvS').ops, rowOf(plan(input({ devs: [dv] })), 'D:dvS').questions], [[], ['In SSDG: read-only']]);
  const dvN = { id: 'dvN', label: 'Test NYC Dev', drive_folder: 'GVC - New York/New Development/Test', market: 'NYC' };
  const rN = rowOf(plan(input({ devs: [dvN] })), 'D:dvN');
  check('an NYC development (no root there) says so plainly, no op', [rN.ops, rN.questions], [[], ['Not in a folder the backfill reads (it has no standard place yet): GVC - New York/New Development/Test']]);
  const z = deal({ name: '12 Elm Rd', market: 'NJ', folder: NJR + '/Colts Neck/12 Elm Rd', fields: full({ '📍 City/Hood': 'Colts Neck' }) });
  const unread = snap({ [NJR]: [d('Colts Neck', d('12 Elm Rd', Object.assign(d('Marketing'), { more: true, dirs: undefined })))] });
  r = rowOf(plan(input({ deals: [z], snapshot: unread })), placeId(z));
  ok('an unread folder inside is a question, never read as empty', r.questions.indexOf("Couldn't read " + NJR + '/Colts Neck/12 Elm Rd/Marketing') !== -1 && !r.ops.length, r);
  const errSnap = snap({ [NJR]: [d('Colts Neck', Object.assign(d('12 Elm Rd, Colts Neck NJ'), { error: 'EPERM' }))] });
  const e = deal({ name: '12 Elm Rd', market: 'NJ', folder: NJR + '/Colts Neck/12 Elm Rd, Colts Neck NJ', fields: full({ '📍 City/Hood': 'Colts Neck' }) });
  r = rowOf(plan(input({ deals: [e], snapshot: errSnap })), placeId(e));
  check('an unreadable place folder is a question', [r.ops, r.questions], [[], ["Couldn't read " + NJR + '/Colts Neck/12 Elm Rd, Colts Neck NJ']]);
}
{
  const a = deal({ name: '12 Elm Rd', market: 'NJ', folder: NJR + '/Colts Neck/12 Elm Rd, Colts Neck NJ', fields: full({ '📍 City/Hood': 'Colts Neck' }) });
  const b = deal({ name: '12 Elm Road', market: 'NJ', folder: NJR + '/Colts Neck/12 Elm Rd Old', fields: full({ '📍 City/Hood': 'Colts Neck', '📍 Zip': null }), core: { zip: '07722' } });
  const res = plan(input({ deals: [a, b], snapshot: snap({ [NJR]: [d('Colts Neck', d('12 Elm Rd, Colts Neck NJ'), d('12 Elm Rd Old'))] }) }));
  [a, b].forEach(x => {
    const r = rowOf(res, placeId(x));
    ok('two places wanting one folder: a question on ' + placeId(x), r.questions.some(q => /^Two places want one folder/.test(q)), r.questions);
    check('and no op at all (question only)', r.ops, []);
  });
}

/* ---------------- a doubt that stops the folder op: question only ---------------- */
{
  // each fixture's name ('12 Elm Road') and empty Zip would otherwise give asana ops: the row must have none
  const needs = o => deal(Object.assign({ name: '12 Elm Road', market: 'NJ', core: { zip: '07722' } }, o,
    { fields: full(Object.assign({ '📍 City/Hood': 'Colts Neck', '📍 Zip': null }, o.f || {})) }));
  const s = snap({ [NJR]: [d('Colts Neck', d('12 Elm Rd, Colts Neck NJ', 'Photos'), d('12 Elm Rd', 'Photos')), d('Wall Township'), d('Elsewhere', d('12 Elm Road'))],
    [FLR]: [d('12 Elm Road')] });
  const cases = [
    ['SSDG', needs({ folder: 'South Street Development Docs/1. Projects/12 Elm Road' }), {}, 'In SSDG: read-only'],
    ['another shared drive', needs({ folder: FLR + '/12 Elm Road' }), {}, 'On another shared drive: ' + FLR + '/12 Elm Road'],
    ['no town folder', needs({ folder: NJR + '/Elsewhere/12 Elm Road', f: { '📍 City/Hood': 'Wall' } }), {}, 'No town folder Wall: is it Wall Township?'],
    ['no town in City/Hood', needs({ folder: NJR + '/Elsewhere/12 Elm Road', f: { '📍 City/Hood': null } }), {}, 'No town in City/Hood'],
    ['the stored folder is gone', needs({ folder: NJR + '/Colts Neck/12 Elm Rd Gone' }), { folder: NJR + '/Colts Neck/12 Elm Rd New' },
      'The stored folder is gone: ' + NJR + '/Colts Neck/12 Elm Rd Gone'],
    ['a merge with shared children', needs({ folder: NJR + '/Colts Neck/12 Elm Rd, Colts Neck NJ' }), {}, 'These folders become one: Photos in both'],
    ['a townFolder mkdir under a question', needs({ folder: 'South Street Development Docs/1. Projects/12 Elm Road' }), { townFolder: 'Wall' }, 'In SSDG: read-only']
  ];
  cases.forEach(([what, x, ov, q]) => {
    const r = rowOf(plan(input({ deals: [x], snapshot: s, overrides: { [placeId(x)]: ov } })), placeId(x));
    check('question only: ' + what + ': no ops', r.ops, []);
    ok('question only: ' + what + ': the question', r.questions.indexOf(q) !== -1, r.questions);
  });
  const fine = needs({ folder: NJR + '/Colts Neck/12 Elm Rd' });
  check('the same fixture with no doubt has its asana ops', kinds(rowOf(plan(input({ deals: [fine], snapshot: s })), placeId(fine))), ['asana-name', 'asana-field']);
  const ny = deal({ name: '400 E59 - 3H', market: 'NYC', folder: NY + '/400 E59', core: { zip: '10022' }, fields: full({ '📍 Zip': null }) });
  check('question only: no unit folder under the stored building', rowOf(plan(input({ deals: [ny], snapshot: snap({ [NY]: [d('400 E59', d('5A'))] }) })), placeId(ny)).ops, []);
  const closedRoot = snap({ [NJR]: [] }); closedRoot.roots[NJR].error = 'EPERM';
  const c = needs({ folder: NJR + '/Elsewhere/12 Elm Road' });
  let rc = rowOf(plan(input({ deals: [c], snapshot: closedRoot, overrides: { [placeId(c)]: { townFolder: 'Wall' } } })), placeId(c));
  check('an unread town root: no mkdir, no op', rc.ops, []);
  ok("an unread town root: Couldn't read the town folders", rc.questions.indexOf("Couldn't read the town folders") !== -1, rc.questions);
  rc = rowOf(plan(input({ deals: [c], snapshot: closedRoot })), placeId(c));
  check('an unread town root with no townFolder: question only', [rc.ops, rc.questions.indexOf("Couldn't read the town folders") !== -1], [[], true]);
  const dv = { id: 'dvQ', label: 'Test Q', drive_folder: 'South Street Development Docs/1. Projects/Test Q', market: 'NJ', asana_project_gid: 'prQ', notesFirstLine: 'No address here' };
  const rd = rowOf(plan(input({ devs: [dv], places: [{ id: 'qq', address: '100 Test St', dev_project_id: 'dvQ' }] })), 'D:dvQ');
  check('a D: row whose folder is a question carries no project address op', [rd.ops, rd.questions], [[], ['In SSDG: read-only']]);
}

/* ---------------- stable checks ---------------- */
{
  const rev = v => Array.isArray(v) ? v.slice().reverse().map(rev) : v && typeof v === 'object' ? Object.keys(v).reduce((o, k) => { o[k] = rev(v[k]); return o; }, {}) : v;
  const a = deal({ name: '12 Elm Road', market: 'NJ', place: 'plS', created: '2026-02-01', folder: NJR + '/Rumson/12 Elm Road', hero: 'Photos/Edited/a.jpg',
    order: ['Photos/Edited/a.jpg', 'Pictures/b.jpg'], fields: full({ '📍 City/Hood': 'Colts Neck', 'ℹ️ Property Type': ['Residential', 'Co-op'] }) });
  const b = deal({ name: '12 Elm Rd (Rental)', market: 'NJ', place: 'plS', created: '2026-02-01', kind: 'rental', folder: NJR + '/Rumson/12 Elm Road/2026 Rental',
    fields: full({ '📍 City/Hood': 'Colts Neck', 'Sale/Rent': 'For Rent' }) });
  const dev = { id: 'dvR', label: 'Test Farms', drive_folder: NJD + '/Test Farms', market: 'NJ' };
  const h1 = deal({ name: '315 Test Ave (House 1)', market: 'NJ', dev: 'dvR', folder: NJD + '/Test Farms/House 1' });
  const h2 = deal({ name: '317 Test Ave (House 2)', market: 'NJ', dev: 'dvR', folder: NJD + '/Test Farms/House 2' });
  const i = input({ deals: [a, b, h1, h2], devs: [dev],
    tasks: [{ gid: 'tS1', name: '20 Test Road', kind: 'listing', market: 'NJ', fields: full() }, { gid: 'tS2', name: '22 Test Road', kind: 'listing', market: 'NJ', fields: full() }],
    docs: [{ property_id: a.prop.id, tool: 'showsheet', output: { path: 'Marketing/Showsheet/a.pdf' }, outputs: [{ path: 'Marketing/Showsheet/b.pdf' }, { path: 'Photos/Edited/c.jpg' }] },
      { property_id: a.prop.id, tool: 'brochure', state: { photos: [{ path: 'Photos/Edited/a.jpg' }, { path: 'Pictures/d.jpg' }] } }],
    snapshot: snap({ [NJR]: [d('Rumson', d('12 Elm Road', d('Photos', 'Edited', 'Edits'), d('Marketing', 'Showsheet', 'Brochures'), d('2026 Rental', 'Pictures'))), d('Colts Neck')],
      [NJD]: [d('Test Farms', d('House 1', 'Pictures', 'Floorplans'), d('House 2', 'Renders')), d('Loose A'), d('Loose B')],
      [NY]: [d('135 East 83', '4A'), d('135 E 83rd St', '5B'), d('140 West 10', '1A')] }) });
  const one = plan(i), two = plan(rev(i));
  check('the same input with every array reversed gives identical rows and checks', JSON.stringify(two.rows), JSON.stringify(one.rows));
  ok('and that input has rows to compare', one.rows.length >= 6, one.rows.map(r => r.id));
}

/* ---------------- a building merge with a unit in both ---------------- */
{
  const x = deal({ name: '135 E83 - 3H', market: 'NYC', folder: NY + '/135 East 83/3H' });
  const y = deal({ name: '135 E83 - 4A', market: 'NYC', folder: NY + '/135 East 83/#4A' });
  const res = plan(input({ deals: [x, y], snapshot: snap({ [NY]: [d('135 East 83', '3H', '#4A'), d('135 E83', '3H')] }) }));
  const m = rowOf(res, 'B:135 East 83');
  check("a shared unit keeps its deal out of the merge row's db-folder", opsOf(m, 'db-folder').map(o => o.id), [y.prop.id]);
  const r = rowOf(res, placeId(x));
  check('its P: row is question only', [r.ops, r.questions], [[], ['3H is in both building folders']]);
  check('a unit only in the source follows the merge', [rowOf(res, placeId(y)).ops[0], rowOf(res, placeId(y)).after],
    [{ op: 'rename', from: NY + '/135 E83/#4A', to: NY + '/135 E83/4A' }, 'B:135 East 83']);
}

/* ---------------- developments ---------------- */
{
  const s = snap({ [NJD]: [d('Peninsula Test', 'Branding - Logos'), d('Archive'), d('Master Template List')] });
  let res = plan(input({ snapshot: s }));
  const id = 'D:' + NJD + '/Peninsula Test';
  check('a development folder with no dev_projects row: a question, no ops', [rowOf(res, id).questions, rowOf(res, id).ops],
    [['Not a development in the workspace: multi-unit (template), single house, or leave?'], []]);
  check('the excluded folders have no row', res.rows.filter(r => r.kind === 'dev').map(r => r.id), [id]);
  res = plan(input({ snapshot: s, overrides: { [id]: { type: 'newdev' } } }));
  check('with type newdev: the template ops', rowOf(res, id).ops, [
    { op: 'mkdir', path: NJD + '/Peninsula Test/1 - Branding' },
    { op: 'move', from: NJD + '/Peninsula Test/Branding - Logos', to: NJD + '/Peninsula Test/1 - Branding/Branding - Logos', deep: true }]);
  { const lv = rowOf(plan(input({ snapshot: s, overrides: { [id]: { type: 'leave' } } })), id); check('with type leave: the row stays, nothing to do, no question (the answer is kept)', [lv.ops, lv.questions], [[], []]); }
}
{
  const dev = { id: 'dv1', label: '610 Test Ave', drive_folder: NJD + '/610 Test Ave', market: 'NJ', house_listing_id: 'ph1' };
  const x = deal({ id: 'ph1', name: '610 Test Avenue', market: 'NJ', dev: 'dv1', folder: NJD + '/610 Test Ave', fields: full({ '📍 City/Hood': 'Testville' }) });
  const F = NJD + '/610 Test Ave';
  let res = plan(input({ deals: [x], devs: [dev], snapshot: snap({ [NJD]: [d('610 Test Ave', d('Marketing', 'Showsheet'), 'Renders')] }) }));
  let r = rowOf(res, 'D:dv1');
  check("a single-house build's inside ops are on its D: row", r.ops.filter(o => o.op !== 'db-paths'), [
    { op: 'rename', from: F + '/Renders', to: F + '/Final Renders' },
    { op: 'move', from: F + '/Marketing/Showsheet', to: F + '/Showsheet', deep: true },
    { op: 'rmdir-if-empty', path: F + '/Marketing' }]);
  check('and its db-paths for the house', opsOf(r, 'db-paths'), [{ op: 'db-paths', propertyId: 'ph1', jobFolder: F, map: [['Marketing/Showsheet/', 'Showsheet/'], ['Renders/', 'Final Renders/']] }]);
  const p = rowOf(res, placeId(x));
  check('its P: row: names only', kinds(p), ['asana-name']);
  check('and after its D: row', p.after, 'D:dv1');
  res = plan(input({ deals: [x], devs: [dev], floorplans: [{ id: 'fp1', property_id: 'ph1', geometry_path: 'Floorplans/Design/x.svg' }],
    snapshot: snap({ [NJD]: [d('610 Test Ave', d('Floorplans', 'Design'))] }) }));
  check('a build\'s db-paths for its house', opsOf(rowOf(res, 'D:dv1'), 'db-paths'), [{ op: 'db-paths', propertyId: 'ph1', jobFolder: F, map: [['Floorplans/', 'Floorplan/']] }]);
  res = plan(input({ deals: [x], devs: [dev], snapshot: snap({ [NJD]: [d('610 Test Ave', 'FINAL RENDERS', 'Architecturals', 'Site Plan', 'Finish Schedule')] }) }));
  r = rowOf(res, 'D:dv1');
  check('the build table', r.ops.filter(o => o.op !== 'db-paths'), [
    { op: 'mkdir', path: F + '/Architecturals & Site Plan' },
    { op: 'move', from: F + '/Architecturals', to: F + '/Architecturals & Site Plan/Architecturals', deep: true },
    { op: 'rename', from: F + '/FINAL RENDERS', to: F + '/Final Renders' },
    { op: 'rename', from: F + '/Finish Schedule', to: F + '/Finishes' },
    { op: 'move', from: F + '/Site Plan', to: F + '/Architecturals & Site Plan/Site Plan', deep: true }]);
  check('a case-only rename keeps its db-paths prefix (stored paths follow the case)', opsOf(r, 'db-paths')[0].map.filter(m => m[0] === 'FINAL RENDERS/'), [['FINAL RENDERS/', 'Final Renders/']]);
  check('the P: row has no folder ops', kinds(rowOf(res, placeId(x))), ['asana-name']);
  // 00 SFH TEMPLATE: a build row with no dev_projects row
  res = plan(input({ snapshot: snap({ [NJD]: [d('00 SFH TEMPLATE', d('Marketing', 'Brochures'))] }) }));
  check('00 SFH TEMPLATE is flattened', rowOf(res, 'D:' + NJD + '/00 SFH TEMPLATE').ops.map(o => o.op), ['move', 'rmdir-if-empty']);
}
{
  const dev = { id: 'dvM', label: 'Test Farms', drive_folder: NJD + '/Test Farms', market: 'NJ' };
  const h1 = deal({ name: '315 Test Ave (House 1)', market: 'NJ', dev: 'dvM', folder: NJD + '/Test Farms/House 1', hero: 'Pictures/a.jpg' });
  const h3 = deal({ name: '317 Test Ave (House 3)', market: 'NJ', dev: 'dvM' });
  const res = plan(input({ deals: [h1, h3], devs: [dev], snapshot: snap({ [NJD]: [d('Test Farms', d('House 1', 'Pictures'), d('House 2'))] }) }));
  const r = rowOf(res, 'D:dvM');
  check('a multi-house build: per House N', r.ops, [
    { op: 'rename', from: NJD + '/Test Farms/House 1/Pictures', to: NJD + '/Test Farms/House 1/Photos' },
    { op: 'db-paths', propertyId: h1.prop.id, jobFolder: NJD + '/Test Farms/House 1', map: [['Pictures/', 'Photos/']] }]);
  ok('a house with no House N folder is a question', r.questions.indexOf('No House 3 folder') !== -1, r.questions);
}
{
  const dev = { id: 'dv2', label: 'Test Lumen', drive_folder: NJD + '/Test Lumen', market: 'NJ' };
  const res = plan(input({ devs: [dev], snapshot: snap({ [NJD]: [d('Test Lumen', 'Branding - Logos', paper('Leases'), 'Deposit Tracking', 'Construction - Drawings')] }) }));
  const r = rowOf(res, 'D:dv2'), F = NJD + '/Test Lumen';
  check('a multi-unit development', r.ops, [
    { op: 'mkdir', path: F + '/1 - Branding' },
    { op: 'move', from: F + '/Branding - Logos', to: F + '/1 - Branding/Branding - Logos', deep: true },
    { op: 'mkdir', path: F + '/7 - Construction Schedule' },
    { op: 'move', from: F + '/Construction - Drawings', to: F + '/7 - Construction Schedule/Construction - Drawings', deep: true }]);
  ok('Leases and Deposit Tracking stay', r.inside.indexOf('stays: Leases') !== -1 && r.inside.indexOf('stays: Deposit Tracking') !== -1, r.inside);
  const r2 = rowOf(plan(input({ devs: [dev], snapshot: snap({ [NJD]: [d('Test Lumen', 'Branding - Logos', d('1 - Branding', 'branding - logos'))] }) })), 'D:dv2');
  check('a template folder already holding the name: no move', r2.ops, []);
  ok('and a question', r2.questions.some(q => /^1 - Branding already holds a Branding - Logos/.test(q)), r2.questions);
}
{
  const dev = { id: 'dv3', label: 'Test Reve', drive_folder: FLD + '/3 - Test Reve', market: 'FL' };
  const res = plan(input({ devs: [dev], snapshot: snap({ [FLD]: [d('3 - Test Reve', '0 - Approved Assets', '1 - Branding', '2 - Marketing - Working Files', '4 - Edge', '4 - Amalfi', '5 - Reporting, Pricing & Comps')] }) }));
  const r = rowOf(res, 'D:dv3');
  check('an FL development with two 4 - folders: no ops', r.ops, []);
  ok('a question naming both', r.questions.some(q => /4 - Amalfi and 4 - Edge/.test(q) && /4 - Edge could be 3 - Edge/.test(q)), r.questions);
}
{
  const dev = { id: 'dv4', label: 'Test Dev', drive_folder: NJD + '/Test Dev', market: 'NJ', asana_project_gid: 'pr1', notesFirstLine: 'A boutique project' };
  const places = [{ id: 'q1', address: '100 Test St', dev_project_id: 'dv4' }, { id: 'q2', address: '100 Test St', dev_project_id: 'dv4' }];
  let r = rowOf(plan(input({ devs: [dev], places, snapshot: snap({ [NJD]: [d('Test Dev')] }) })), 'D:dv4');
  check('a project with no address in its description', r.ops, [{ op: 'asana-project-address', projectGid: 'pr1', address: '100 Test St' }]);
  r = rowOf(plan(input({ devs: [Object.assign({}, dev, { notesFirstLine: '100 Test St' })], places, snapshot: snap({ [NJD]: [d('Test Dev')] }) })), 'D:dv4');
  check('a project already starting with its address: no row', r, undefined);
}

/* ---------------- pure ---------------- */
{
  const freeze = o => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.keys(o).forEach(k => freeze(o[k])); } return o; };
  const x = deal({ name: '12 Elm Rd', market: 'NJ', folder: NJR + '/Rumson/12 Elm Road', hero: 'Photos/Edited/a.jpg', order: ['Photos/Edited/a.jpg'],
    fields: full({ '📍 City/Hood': 'Colts Neck', 'ℹ️ Property Type': ['Residential'] }) });
  const dev = { id: 'dv1', label: '610 Test Ave', drive_folder: NJD + '/610 Test Ave', market: 'NJ', house_listing_id: 'ph9' };
  const i = freeze(input({ deals: [x], devs: [dev], docs: [{ property_id: x.prop.id, tool: 'showsheet', output: { path: 'Marketing/Showsheet/a.pdf' }, outputs: [], built_from: {}, state: {} }],
    snapshot: snap({ [NJR]: [d('Rumson', d('12 Elm Road', d('Photos', 'Edited'), d('Marketing', 'Showsheet'))), d('Colts Neck')],
      [NJD]: [d('610 Test Ave', d('Marketing', 'Showsheet')), d('Loose Test')], [NY]: [d('135 East 83', '4A')] }) }));
  let err = null, res;
  try { res = PL.planBackfill(i); } catch (e) { err = e.message; }
  check('the planner never writes: frozen inputs', err, null);
  ok('and still plans', res && res.rows.length >= 3, res && res.rows.map(r => r.id));
  const r = rowOf(res, placeId(x));
  ok('a document path follows Marketing\\Showsheet', opsOf(r, 'db-paths')[0].map.some(m => m[0] === 'Marketing/Showsheet/' && m[1] === 'Showsheet/'), r.ops);
  check('the questions list is every row with a question', res.questions.map(q => q.id), res.rows.filter(q => q.questions.length).map(q => q.id));
}

/* ---------------- the run log ---------------- */
{
  const lines = [
    { at: '2026-11-10T10:00:00Z', row: 'B:1', op: 'merge', state: 'start' },
    { at: '2026-11-10T10:00:01Z', row: 'B:1', op: 'kept', state: 'skipped', from: 'x/135 East 83/Lease.pdf', to: 'x/135 E83/Lease.pdf', why: 'paperwork' },
    { at: '2026-11-10T10:00:02Z', row: 'B:1', op: 'row-end', state: 'done' },
    { at: '2026-11-10T10:00:03Z', row: 'P:2', op: 'row-end', state: 'done' },
    { at: '2026-11-10T11:00:00Z', row: 'P:2', op: 'row-end', state: 'undone', why: 'undo' }
  ];
  check('rowStatus: done', L.rowStatus(lines, 'B:1'), 'done');
  check('rowStatus: undone', L.rowStatus(lines, 'P:2'), 'undone');
  check('rowStatus: none', L.rowStatus(lines, 'P:3'), null);
  check('keptOps: the kept lines of a done row', L.keptOps(lines), { 'B:1': [{ from: 'x/135 East 83/Lease.pdf', to: 'x/135 E83/Lease.pdf', why: 'paperwork' }] });
  const later = lines.concat([{ at: '2026-11-12T10:00:00Z', row: 'B:1', op: 'row-end', state: 'done' }]);
  check('keptOps: only the newest run', L.keptOps(later), {});

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-logs-'));
  try {
    fs.writeFileSync(path.join(tmp, 'backfill-log-2026-11-10-1000.jsonl'), lines.slice(0, 4).map(l => JSON.stringify(l)).join('\n') + '\n');
    fs.writeFileSync(path.join(tmp, 'backfill-undo-2026-11-10-1100.jsonl'), JSON.stringify(Object.assign({ undoes: 'backfill-log-2026-11-10-1000.jsonl' }, lines[4])) + '\n{torn');
    fs.writeFileSync(path.join(tmp, 'other.jsonl'), JSON.stringify({ at: '1', row: 'X', op: 'row-end', state: 'done' }) + '\n');
    const read = L.readLogs(tmp);
    check('readLogs reads both globs, sorted by at', read.map(l => [l.row, l.state, l.file]), [
      ['B:1', 'start', 'backfill-log-2026-11-10-1000.jsonl'], ['B:1', 'skipped', 'backfill-log-2026-11-10-1000.jsonl'], ['B:1', 'done', 'backfill-log-2026-11-10-1000.jsonl'],
      ['P:2', 'done', 'backfill-log-2026-11-10-1000.jsonl'], ['P:2', 'undone', 'backfill-undo-2026-11-10-1100.jsonl']]);
    check('readLogs: status from files', [L.rowStatus(read, 'B:1'), L.rowStatus(read, 'P:2')], ['done', 'undone']);
    check('readLogs: kept by file', Object.keys(L.keptOps(read)), ['B:1']);
    check('readLogs on a missing folder', L.readLogs(path.join(tmp, 'nope')), []);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }

  // a kept move is proposed again, and says why
  const dev = { id: 'dvK', label: 'Test Kept', drive_folder: NJD + '/Test Kept', market: 'NJ' };
  const logs = [{ at: '2026-11-10T10:00:00Z', row: 'D:dvK', op: 'kept', state: 'skipped', from: NJD + '/Test Kept/Marketing', to: NJD + '/Test Kept/2 - Marketing - Working Files/Marketing', why: 'paperwork' },
    { at: '2026-11-10T10:00:01Z', row: 'D:dvK', op: 'row-end', state: 'done' }];
  const r = rowOf(plan(input({ devs: [dev], priorLogs: logs, snapshot: snap({ [NJD]: [d('Test Kept', 'Marketing')] }) })), 'D:dvK');
  check('a kept move is proposed again', kinds(r), ['mkdir', 'move']);
  ok('and inside says kept', r.inside.indexOf('kept: Marketing (paperwork)') !== -1, r.inside);
}

/* ---------------- final review fixes ---------------- */
{
  // B1: a past list-side task (no deal) in the same place folder as a deal is that place, not a second one
  const x = deal({ name: '12 Elm Rd', market: 'NJ', folder: NJR + '/Colts Neck/12 Elm Rd, Colts Neck NJ', fields: full({ '📍 City/Hood': 'Colts Neck' }) });
  const t = { gid: 'tB1', name: '12 Elm Road', kind: 'listing', market: 'NJ', fields: full({ '📍 City/Hood': 'Colts Neck', '📍 Zip': null }), property_id: null };
  const s = snap({ [NJR]: [d('Colts Neck', d('12 Elm Rd, Colts Neck NJ', d('Photos', 'Edited')))] });
  const res = plan(input({ deals: [x], tasks: [t], found: { tB1: NJR + '/colts neck/12 Elm Rd, Colts Neck NJ' }, snapshot: s }));
  const p = rowOf(res, placeId(x)), tr = rowOf(res, 'T:tB1');
  check('B1: the P: row keeps all its ops', kinds(p), ['rename', 'rename', 'db-folder', 'db-paths']);
  ok('B1: no two-places question', !p.questions.length && !tr.questions.length, [p.questions, tr.questions]);
  check('B1: the T: row has only Asana ops', kinds(tr), ['asana-name']);
  check('B1: and waits for the P: row', tr.after, placeId(x));
  ok('B1: and says where its folder is', tr.inside.indexOf('Its folder is on row ' + placeId(x)) !== -1, tr.inside);
  // a T: row in another folder that wants the same one is still two places
  const t2 = Object.assign({}, t, { gid: 'tB1b' });
  const s2 = snap({ [NJR]: [d('Colts Neck', d('12 Elm Rd, Colts Neck NJ'), d('12 Elm Rd Old'))] });
  const res2 = plan(input({ deals: [x], tasks: [t2], found: { tB1b: NJR + '/Colts Neck/12 Elm Rd Old' }, snapshot: s2 }));
  ok('B1: another folder wanting the same one is still two places', rowOf(res2, 'T:tB1b').questions.some(q => /^Two places/.test(q)) && !rowOf(res2, 'T:tB1b').ops.length, rowOf(res2, 'T:tB1b'));
}
{
  // B2: a no-unit NYC place whose name wants another building: never while other places live in its folder
  const x = deal({ name: '14 E80', market: 'NYC', folder: NY + '/12 E80' });
  const y = deal({ name: '12 E80 - 3A', market: 'NYC', folder: NY + '/12 E80/3A' });
  let res = plan(input({ deals: [x, y], snapshot: snap({ [NY]: [d('12 E80', '3A', '5B', paper('Docs'))] }) }));
  let r = rowOf(res, placeId(x));
  check('B2: another deal and a unit folder in the building: question only', [r.ops, r.questions], [[], ['Other places live in this building: rename it on its building row']]);
  res = plan(input({ deals: [x], snapshot: snap({ [NY]: [d('12 E80', '5B', paper('Docs'))] }) }));
  r = rowOf(res, placeId(x));
  check('B2: a unit folder alone: question only', [r.ops, r.questions], [[], ['Other places live in this building: rename it on its building row']]);
  res = plan(input({ deals: [x, y], snapshot: snap({ [NY]: [d('12 E80', 'Photos', paper('Docs'))] }) }));
  r = rowOf(res, placeId(x));
  check('B2: another stored row under it: question only', [r.ops, r.questions], [[], ['Other places live in this building: rename it on its building row']]);
  res = plan(input({ deals: [x], snapshot: snap({ [NY]: [d('12 E80', 'Photos', paper('Docs'), '2026 Sale')] }) }));
  r = rowOf(res, placeId(x));
  check('B2: only its own pieces, Docs and a year folder: renamed', r.ops.slice(0, 1), [{ op: 'rename', from: NY + '/12 E80', to: NY + '/14 E80' }]);
}
{
  // B4a: a pitch's pieces stored under a folder the inside ops rename: question only
  const x = deal({ name: '12 Elm Rd', market: 'NJ', folder: NJR + '/Colts Neck/12 Elm Rd', fields: full({ '📍 City/Hood': 'Colts Neck' }) });
  const s = snap({ [NJR]: [d('Colts Neck', d('12 Elm Rd', d('Photos', 'Edited'), 'Pitches'))] });
  const pitch = { id: 'pi1', drive_folder: NJR + '/Colts Neck/12 Elm Rd' };
  let r = rowOf(plan(input({ deals: [x], pitches: [pitch], docs: [{ pitch_id: 'pi1', property_id: null, tool: 'cma', output: { path: 'Photos/Edited/a.jpg' } }], snapshot: s })), placeId(x));
  check('B4a: a pitch document under a renamed folder', [r.ops, r.questions], [[], ['Pitch pieces would lose their paths']]);
  r = rowOf(plan(input({ deals: [x], pitches: [pitch], requests: [{ id: 'rq1', pitch_id: 'pi1', property_id: null, result: { path: 'Pitches/map.pdf' } }], snapshot: s })), placeId(x));
  check('B4a: a pitch piece request under a renamed folder', [r.ops, r.questions], [[], ['Pitch pieces would lose their paths']]);
  r = rowOf(plan(input({ deals: [x], pitches: [{ id: 'pi2', drive_folder: NJR + '/Colts Neck/12 Elm Rd/Pitches' }], snapshot: s })), placeId(x));
  check("B4a: a pitch's own folder renamed inside", [r.ops, r.questions], [[], ["A pitch's stored folder would lose its path"]]);
  r = rowOf(plan(input({ deals: [x], pitches: [pitch], docs: [{ pitch_id: 'pi1', property_id: null, tool: 'cma', output: { path: 'Floorplan/x.pdf' } }], snapshot: s })), placeId(x));
  check('B4a: a pitch path nothing moves: the row runs', kinds(r), ['rename', 'rename', 'db-paths']);

  // B4b: a place merge whose source holds paperwork anywhere: question only
  const a = deal({ name: '12 Elm Rd', market: 'NJ', folder: NJR + '/Colts Neck/12 Elm Rd Old', fields: full({ '📍 City/Hood': 'Colts Neck' }) });
  const ms = deep => snap({ [NJR]: [d('Colts Neck', d('12 Elm Rd Old', deep ? d('Marketing', d('Offers', loose('x'))) : 'Video'), d('12 Elm Rd', 'Photos'))] });
  r = rowOf(plan(input({ deals: [a], snapshot: snap({ [NJR]: [d('Colts Neck', d('12 Elm Rd Old', d('Marketing', paper('Docs'))), d('12 Elm Rd', 'Photos'))] }) })), placeId(a));
  check('B4b: paperwork in the source of a merge', [r.ops, r.questions], [[], ['Paperwork would stay behind in ' + NJR + '/Colts Neck/12 Elm Rd Old: merge by hand']]);
  r = rowOf(plan(input({ deals: [a], snapshot: ms(true) })), placeId(a));
  check('B4b: a loose paperwork file deep in the source', r.ops, []);
  r = rowOf(plan(input({ deals: [a], snapshot: ms(false) })), placeId(a));
  check('B4b: no paperwork: the merge stays', kinds(r).slice(0, 1), ['merge']);

  // B4c: a multi-unit development whose top folder holds stored paths: question only
  const dev = { id: 'dvC', label: 'Test Crest', drive_folder: NJD + '/Test Crest', market: 'NJ' };
  const ds = snap({ [NJD]: [d('Test Crest', 'Branding - Logos', 'Marketing Plans')] });
  const u = deal({ name: '1 Crest Way - 2A', market: 'NJ', dev: 'dvC', folder: NJD + '/Test Crest', hero: 'Marketing Plans/a.jpg' });
  r = rowOf(plan(input({ deals: [u], devs: [dev], snapshot: ds })), 'D:dvC');
  check('B4c: a deal path under a moved top folder', [r.ops, r.questions], [[], ['Stored pieces would lose their paths']]);
  r = rowOf(plan(input({ devs: [dev], pitches: [{ id: 'piC', drive_folder: NJD + '/Test Crest/Branding - Logos' }], snapshot: ds })), 'D:dvC');
  check('B4c: a pitch folder under a moved top folder', [r.ops, r.questions], [[], ['Stored pieces would lose their paths']]);
  r = rowOf(plan(input({ devs: [dev], snapshot: ds })), 'D:dvC');
  check('B4c: nothing stored there: the moves', kinds(r), ['mkdir', 'move', 'mkdir', 'move']);

  // B4d: a multi-house build with a house deal whose House can't be read: question only
  const mdev = { id: 'dvH', label: 'Test Acres', drive_folder: NJD + '/Test Acres', market: 'NJ' };
  const h1 = deal({ name: '315 Acre Ave (House 1)', market: 'NJ', dev: 'dvH', folder: NJD + '/Test Acres/House 1' });
  const hx = deal({ name: '319 Acre Ave', market: 'NJ', dev: 'dvH', folder: NJD + '/Test Acres', hero: 'House 1/Pictures/a.jpg' });
  r = rowOf(plan(input({ deals: [h1, hx], devs: [mdev], snapshot: snap({ [NJD]: [d('Test Acres', d('House 1', 'Pictures'))] }) })), 'D:dvH');
  check('B4d: which house?', [r.ops, r.questions], [[], ['Which house? (319 Acre Ave)']]);
}

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
