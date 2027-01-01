/* node scripts/test-dev-notices.js: how many notices copying a template could send (helper/dev-notices.js), and what the page says of it
   (assets/js/dev-start.js noticesOf, warning). Made-up people and numbers; no request leaves this test. */
'use strict';
const DN = require('../helper/dev-notices.js'), F = require('../assets/js/dev-start.js');
let pass = 0; const failures = [];
const check = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g); };
const AT = '2026-12-21T16:00:00.000Z', soon = s => new Date(Date.parse(AT) + s * 1000).toISOString(), P = { a: { gid: 'a', name: 'Sample A' }, b: { gid: 'b', name: 'Sample B' }, c: { gid: 'c', name: 'Sample C' } };
const T = (gid, who, more) => Object.assign({ gid, created_at: soon(4), num_subtasks: 0, followers: who.map(k => P[k]) }, more);

function world(o) {
  o = o || {};
  const log = [], rows = {};
  const projects = Object.assign({
    1: { created_at: '2026-10-01T10:00:00.000Z', created_from_template: { gid: '901' }, members: [P.c] },
    2: { created_at: AT, created_from_template: { gid: '901' }, members: [P.a, P.b] },
    3: { created_at: '2026-12-25T10:00:00.000Z', created_from_template: { gid: '777' }, members: [P.c] },
    4: { created_at: '2026-12-26T10:00:00.000Z', created_from_template: null, members: [P.c] }
  }, o.projects);
  const at = Object.assign({
    '/projects/2/tasks': [T('t1', ['a', 'b'], { num_subtasks: 2 }), T('t2', ['a']), T('late', ['c', 'a'], { created_at: '2026-12-28T10:00:00.000Z', num_subtasks: 1 })],
    '/tasks/t1/subtasks': [T('s1', ['a'], { num_subtasks: 1 }), T('s2', [], { created_at: soon(9000) })], '/tasks/s1/subtasks': [T('s3', ['b'])], '/tasks/late/subtasks': [T('x', ['c'])]
  }, o.at);
  const asana = { get: async (p, q) => {
    log.push(p); if (o.fail && o.fail.test(p)) { const e = new Error('down'); e.status = o.status; throw e; }
    const m = /^\/projects\/(\d+)$/.exec(p); if (m) { if (!projects[m[1]]) { const e = new Error('gone'); e.status = 404; throw e; } return [projects[m[1]]]; }
    return at[p] || []; } };
  const db = { rows, select: async (t, m) => { if (o.dbDown) throw new Error('no records'); return t === 'dev_projects' ? ['1', '2', '3', '4', null, '5'].map(g => ({ id: 'd' + g, asana_project_gid: g })) : rows[m.kind] ? [rows[m.kind]] : []; }, upsert: async (t, r) => { r.forEach(x => { rows[x.kind] = x; }); return r; } };
  return { asana, db, log };
}
const sw = (o) => Object.assign({ on: true, templates: { house: { gid: '901' } } }, o);

(async () => {
  {
    const w = world(), c = await DN.counted({ db: w.db, asana: w.asana, template: '901' });
    check('the newest one from the same template: each task and smaller step that came with it, once a follower, and its members; what a teammate added later is left out', c, { n: 7, who: [['Sample A', 4], ['Sample B', 3]] });
    check('a later task is not even opened, and only the five projects were asked for', [w.log.filter(p => /late/.test(p)).length, w.log.filter(p => /^\/projects\/\d+$/.test(p)).length], [0, 5]);
    check('another template: counted from its own development, never the newest of all', await DN.counted({ db: w.db, asana: w.asana, template: '555' }), null);
    check('one with no task left: not known, never none', await DN.counted({ db: w.db, asana: world({ at: { '/projects/2/tasks': [] } }).asana, template: '901' }), null);
    const bad = async o => { const x = world(o); return DN.counted({ db: x.db, asana: x.asana, template: '901' }).then(() => 'counted', e => e.message); };
    check('a read that fails: no count at all, never a part of one', [await bad({ fail: /subtasks/ }), await bad({ fail: /projects\/1$/, status: 500 }), await bad({ dbDown: true })], ['down', 'down', 'no records']);
    const many = Array.from({ length: 400 }, (_, i) => T('m' + i, ['a'], { num_subtasks: 1 })); check('it stops at its most reads', await bad({ at: { '/projects/2/tasks': many } }), 'more than ' + DN.MOST + ' reads');
  }
  {
    const w = world(); let t = Date.parse('2027-01-02T12:00:00Z'), s = sw(); const mk = () => DN.noticeSayer({ db: w.db, asana: w.asana, read: () => s, now: () => new Date(t) }); let say = mk();
    const row = () => w.db.rows['start-dev-notices'], reads = async f => { const n = w.log.length; await f(); return w.log.length - n; };
    check('the row: the house counted, the building not set up', [await say(), JSON.parse(row().detail).house.n, JSON.parse(row().detail).building, row().ok], [true, 7, null, true]);
    check('no template number in what the page can read', /901/.test(row().detail), false);
    check('the page believes it for a house, not for a building', [F.noticesOf(row(), 'house', t).n, F.noticesOf(row(), 'two', t).n, F.noticesOf(row(), 'building', t), F.noticesOf(row(), null, t)], [7, 7, null, null]);
    check('not read again the same day, nor when the app is started again', [await reads(say), await reads(() => mk()())], [0, 0]);
    t += DN.DAY_MS + 1; check('the next day it is', await reads(say) > 0, true);
    s = sw({ templates: { house: { gid: '777' } } }); await say(); check('another template in the switch file: counted again at once, and the old number is gone', JSON.parse(row().detail).house, null);
    s = sw({ on: false }); t += DN.DAY_MS * 2; check('switched off: nothing is read', await reads(say), 0);
    const old = JSON.stringify(row()); w.asana.get = async () => { throw new Error('down'); }; s = sw({ templates: { house: { gid: '777' } } }); check('Asana down: the last row stays as it is, and it waits an hour', [await say(), JSON.stringify(row()) === old, await say()], [false, true, false]);
    s = sw(); await say(); check('another template and Asana down: the old one\'s numbers are not believed for it', [row().ok, F.noticesOf(row(), 'house', t)], [false, null]);
    check('a week old: the page no longer believes it', F.noticesOf({ ok: true, checked_at: '2027-01-02T12:00:00Z', detail: '{"house":{"n":7,"who":[["Sample A",7]]}}' }, 'house', '2027-01-09T12:00:01Z'), null);
  }
  {
    const w = F.warning({ n: 103, who: [['Sample A', 61], ['Sample B', 7]] });
    check('the total rounded up to the next ten, never down, each person as counted, and said to be an estimate', [w.title, w.who, /estimate/.test(w.lines.join(' '))], ['This could send up to about 110 Asana notices', [['Sample A', 'up to 61'], ['Sample B', 'up to 7']], true]);
    check('on a ten it stays there; a template grown past 156 is said as it is', [150, 151, 412].map(n => F.warning({ n, who: [['A', n]] }).title.replace(/\D+/g, '')), ['150', '160', '420']);
    check('not counted: no number anywhere', [F.warning(null).who, /\d/.test(JSON.stringify(F.warning(null)))], [undefined, false]);
    check('a row that makes no sense is no count', [null, {}, { ok: true, checked_at: 'x', detail: '{}' }, { ok: true, checked_at: AT, detail: '{"house":{"n":0,"who":[]}}' }, { ok: true, checked_at: AT, detail: 'null' }].map(r => F.noticesOf(r, 'house', AT)), [null, null, null, null, null]);
  }
  console.log(pass + ' passed, ' + failures.length + ' failed'); failures.forEach(f => console.log('  FAIL ' + f)); process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
