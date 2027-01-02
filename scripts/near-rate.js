/* How often near-home.js would ask without need: every home, development and pipeline line we hold is typed again, as it stands, and what it would be asked about is
   counted. Every New York home's unit is also looked for in its building's folder, when the drive is there. Read-only.

     node scripts/near-rate.js <backup folder> [--list] [--drive "G:/Shared drives"]

   --list names the pairs: listings and developments by name, a task by its number and a unit's folder by its building, since their names can hold a client's. */
'use strict';
const fs = require('fs'), path = require('path'), JS = '../assets/js/';
const NEAR = require(JS + 'near-home.js'), ADDR = require(JS + 'address-aliases.js'), GP = require(JS + 'places.js'), FR = require(JS + 'folder-request.js'), DS = require(JS + 'dev-start.js'), MK = require(JS + 'markets.js');
const FF = require('../helper/fresh-folder.js'), FW = require('../helper/folder-where.js');
const dir = process.argv[2], show = process.argv.includes('--list'), at = process.argv.indexOf('--drive'), drive = at === -1 ? null : process.argv[at + 1];
const read = f => JSON.parse(fs.readFileSync(path.join(dir, f + '.json'), 'utf8'));
const d = { props: read('properties').filter(p => p.market && p.stage), pitches: read('pitches'), devs: read('dev_projects'), lines: read('dev_pipeline'), tasks: read('asana_tasks').filter(t => t.kind === 'listing') };
const opts = (market, more) => Object.assign({ market, state: MK.get(market).name, readings: FR.readings, streetsOf: DS.streetsOf, sameTown: GP.sameTown }, more);
const named = r => r.sort === 'task' ? 'task ' + r.gid : r.sort === 'folder' ? 'a folder in ' + path.posix.dirname(r.path) : r.label + ' (' + r.sort + (r.row.stage ? ', ' + r.row.stage : '') + ')';
function run(title, list) {
  let asked = 0; const sorts = {}, pairs = [];
  list.forEach(x => { if (!x.hit.length) return; asked++; x.hit.forEach(h => { sorts[h.sort] = (sorts[h.sort] || 0) + 1; pairs.push(x.name + '   ~   ' + named(h)); }); });
  console.log(title + ': ' + list.length + ' typed again as they stand, ' + asked + ' would be asked (' + (list.length ? (100 * asked / list.length).toFixed(1) : 0) + '%) ' + JSON.stringify(sorts));
  if (show) pairs.forEach(p => console.log('  ' + p));
}
(async () => {
  const seen = new Set(), homes = [];
  d.props.filter(p => p.side !== 'buy').forEach(p => {
    const h = FF.homeOf(p), id = [p.market, ADDR.normalize(h.address), ADDR.unitKey(h.unit), h.town].join('|').toLowerCase();
    if (!/^\d/.test(h.address) || seen.has(id)) return; seen.add(id);
    homes.push({ p, h, name: p.label, hit: NEAR.found(h, d, opts(p.market)) });
  });
  run('Homes', homes);
  run('Developments', d.devs.map(v => ({ v, f: v.facts || {}, at: DS.streetsOf(v).filter(s => /^\d/.test(s))[0] })).filter(x => x.at).map(x => ({ name: x.v.label, hit: NEAR.found({ address: x.at, town: x.f.town }, Object.assign({}, d, { lines: [] }), opts(x.v.market, { dev: true, own: x.v.id })) })));
  run('Pipeline lines, as a development', d.lines.filter(l => MK.get(l.state) && !l.gone_at && !l.dev_project_id && DS.hasNumber(DS.bare(l.name))).map(l => ({ name: l.name, hit: NEAR.found({ address: ADDR.splitName(DS.bare(l.name)).street, town: l.town }, Object.assign({}, d, { lines: [] }), opts(l.state, { dev: true })) })));
  if (!drive) return;
  const D = FW.driveLister(drive), linked = d.props.concat(d.pitches).filter(FF.linked), out = [], units = { all: 0, near: 0 };
  for (const x of homes) out.push({ name: x.name, hit: await FW.nearFolders(D, { market: x.p.market, type: x.p.kind === 'rental' ? 'rental' : 'resale', home: x.h, rows: linked }) });
  run('Homes, against the folders in Drive', out);
  // a building's own unit folders against each other: how often a second unit there would be asked about the first
  for (const b of await FW.dirsOf(D, 'GVC - New York/Building Information') || []) {
    const us = await FW.dirsOf(D, 'GVC - New York/Building Information/' + b) || [];
    us.filter(u => /^\w{1,5}$/.test(u)).forEach(u => { units.all++; if (us.some(n => n !== u && NEAR.unitNear(n, u))) units.near++; });
  }
  console.log('Plain New York unit folders: ' + units.all + ', with another folder beside them that would be asked about: ' + units.near);
})();
