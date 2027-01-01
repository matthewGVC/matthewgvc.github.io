/* ============================================================
   DEV ASKS PROVE — what helper/dev-asks.js would do in the real Asana, with nothing sent. Run by a person, any time.

     node helper/dev-asks-prove.js

   It runs the app's own code on the real developments and the real pipeline, read only: every write to Asana is caught here and printed instead,
   and nothing is saved in the database. It says, for each New Jersey house, whether a task would be made ("there already" is right for one that has
   its own), first as the app would ask and again with the house's pipeline line hidden, so its street alone has to find it; then what a house, a line
   and a change to a line that don't exist yet would send, which shows that the projects, sections and fields are found by name.
     check({ cfg, db, call, list, say }) → { ok, houses, sent }   the parts are a test's stand-ins
   ============================================================ */
'use strict';

const fs = require('fs'), os = require('os'), path = require('path');
const D = require('../assets/js/dev-asks.js'), W = require('../assets/js/workspace-data.js');
const { createWriter } = require('./dev-asks.js');
const ALL = { dates: ['NJ', 'FL'], step: ['NJ', 'FL'], house: ['NJ'], line: ['NJ', 'FL'], newline: ['NJ', 'FL'] };

async function check(o) {
  const say = o.say || console.log, home = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-dev-asks-prove-')), sent = [];
  const caught = async (method, at, body) => { sent.push([method, at.split('?')[0], body && body.data]); throw Object.assign(new Error('caught'), { status: 400 }); };
  const call = async (method, at, body) => (method === 'GET' ? o.call('GET', at) : caught(method, at, body));
  /* one ask, worked by the app's own writer over a database that is read and never written */
  async function ask(a, hide) {
    const row = Object.assign({ id: 'prove', status: 'waiting', asked_at: new Date().toISOString(), sent_at: null, task_gid: null, dev_project_id: null }, a), from = sent.length;
    const db = {
      select: async (t, m, c, x) => (t === 'members' ? [{ role: 'owner' }] : t === 'dev_asks' ? (x && x.where && ['waiting', 'working'].indexOf(row.status) !== -1 ? [Object.assign({}, row)] : []) :
        hide && t === 'dev_pipeline' ? [] : (await o.db.select(t, m, c, x)).map(d => (hide && t === 'dev_projects' ? Object.assign({}, d, { slug: 'hidden', facts: Object.assign({}, d.facts, { pipeline: null }) }) : d))),
      update: async (t, m, p) => { if (t !== 'dev_asks') return []; Object.assign(row, p); return [Object.assign({}, row)]; }, upsert: async () => []
    };
    await createWriter({ db, call, post: caught, list: o.list, home, asana: o.cfg.asana, on: ALL, log: () => {} }).run();
    return { error: row.error || null, status: row.status, sent: sent.slice(from) };
  }
  try {
    const devs = (await o.db.select('dev_projects', { market: 'NJ' }, 'id,slug,label,status,archived_at,house_listing_id,facts')).filter(d => !d.archived_at && d.status === 'active' && (d.facts || {}).kind === 'sfh');
    const houses = [];
    for (const d of devs) for (const lot of W.homesOf(d) === 2 ? [1, 2] : [null]) {
      const a = { kind: 'house', market: 'NJ', dev_project_id: d.id, label: D.houseName(d.facts.address || d.label, lot), value: { lot, address: d.facts.address || d.label, town: d.facts.town || null } };
      const as = await ask(a), alone = await ask(a, true);
      houses.push({ name: a.label, as: as.error, alone: alone.error, sent: as.sent.length + alone.sent.length });
      say(a.label + ': ' + (as.sent.length ? 'WOULD SEND ' + JSON.stringify(as.sent) : as.error) + ' | by its street alone: ' + (alone.sent.length ? 'WOULD SEND ' + JSON.stringify(alone.sent) : alone.error));
    }
    const line = (await o.db.select('dev_pipeline', { state: 'FL', section: 'Imminent' }, 'asana_gid,name,units,state', { limit: 1 }))[0];
    const tries = [['a new house', { kind: 'house', market: 'NJ', dev_project_id: devs[0] && devs[0].id, label: '1 Proof St', value: { lot: null, address: '1 Proof St', town: 'Brielle' } }, true],
      ['a new line', { kind: 'newline', market: 'FL', label: 'Proof Point', value: { name: 'Proof Point', state: 'FL', town: 'Delray Beach', units: 2, est: '2028-01-01', section: 'Imminent' } }],
      ['a line\'s units', line && { kind: 'line', market: 'FL', task_gid: line.asana_gid, label: line.name, value: { units: (line.units || 0) + 1 }, seen: { units: line.units } }]].filter(x => x[1]);
    let found = true;
    for (const [what, a, hide] of tries) { const r = await ask(a, hide); if (r.sent.length !== 1) found = false; say(what + ' would send: ' + (r.sent.length ? JSON.stringify(r.sent) : 'nothing, ' + r.error)); }
    const ok = found && houses.length > 0 && houses.every(h => !h.sent && h.as === D.SAY.there);
    say(ok ? 'All ' + houses.length + ' houses are in Asana already, and nothing would be made twice.' : 'NOT AS EXPECTED: read the lines above.');
    return { ok, houses, sent };
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
}

async function main() {
  const cfg = require('./config.js').loadConfig(), read = require('./asana-write.js').folderCaller(cfg);
  return check({ cfg, db: require('./supabase.js').createClient(cfg), list: require('./asana/client.js').createAsana(cfg).get, call: (m, at) => { if (m !== 'GET') throw new Error('read only'); return read('GET', at); } });
}
module.exports = { check };
if (require.main === module) main().then(r => { process.exitCode = r.ok ? 0 : 1; }, e => { console.error(e.message); process.exitCode = 1; });
