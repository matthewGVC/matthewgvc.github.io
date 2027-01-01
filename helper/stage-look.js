/* ============================================================
   STAGE LOOK: looks at Asana and changes nothing (R11). Three ways to run it, by hand:

     node helper/stage-look.js NJ                 the New Jersey listings project (or FL, or NYC): its sections, and whether the fields
                                                  and choices the desktop app uses are there under the names it expects
                                                  (Point Person only where the market has it: markets.js pointPerson)
     node helper/stage-look.js <task gid>         one task: its status, EVERY project and section it is in, and how many subtasks,
                                                  followers and comments it has
     node helper/stage-look.js <task gid> watch   the same, then waits (10 minutes at most) for somebody to move the task, and looks again
                                                  5, 15 and 30 seconds and 5 minutes after, saying what changed

   Every call goes through getOnly(), which refuses anything but a GET, and this file names no other verb. People are counted, never named.
   scripts/test-stage-look.js fails on any other call.

     look({ what, watch, cfg, call, say, sleep }) → { ok, missing } for a market, { ok, looks: [{ at, record }] } for a task
     main(argv, deps)   the command line; deps are a test's stand-ins
   ============================================================ */
'use strict';

const AW = require('./asana-write.js');
const MK = require('../assets/js/markets.js');
const MAP = require('../assets/js/asana-map.js');
const MOVES = require('../assets/js/stage-moves.js');
const { findField } = require('./asana/allow.js');

const LOOKS = [5, 15, 30, 300];      // seconds after the move is seen
const POLL_S = 5, WAIT_S = 600;      // how often it looks for the move, and for how long
const USAGE = 'node helper/stage-look.js <NJ|FL|NYC>   or   node helper/stage-look.js <task gid> [watch]';

/* the choices the desktop app picks by name, field by field */
const CHOICES = code => ({ 'Listing Status': ['In Prep to List', 'Lead'], 'Deal Side': ['List Side', 'Landlord'], 'Sale/Rent': ['For Sale', 'For Rent'], '📍 State': [MK.name(code)] });

function getOnly(call) {
  return async (method, path) => {
    if (method !== 'GET') throw new Error('This only looks: a ' + method + ' was refused.');
    return call('GET', path);
  };
}
const countOf = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

async function market(code, o) {
  const say = o.say, gid = o.cfg && o.cfg.asana && o.cfg.asana.listings && o.cfg.asana.listings[code], missing = [];
  if (!gid) throw new Error('The ' + MK.name(code) + ' listings project is not known here.');
  const read = await AW.readProject(o.call, String(gid));
  say(MK.name(code) + ' listings project');
  say('Sections: ' + read.sections.map(s => s.name).join(' | '));
  const wanted = Object.keys(MOVES.MOVES).filter(k => MOVES.MOVES[k].group !== 'house' || code === 'NJ').map(k => MOVES.MOVES[k].section).concat('in prep to list', 'leads').filter((s, i, a) => a.indexOf(s) === i);
  wanted.forEach(w => { const n = read.sections.filter(s => MAP.norm(s.name) === MAP.norm(w)).length; if (n !== 1) missing.push('section "' + w + '": ' + n + ' found, one is needed'); });
  Object.keys(MOVES.MOVES).map(k => MOVES.MOVES[k]).filter(m => m.date && !(m.ifField && code !== 'NYC')).map(m => MOVES.MOVE_DATES[m.date]).filter((n, i, a) => a.indexOf(n) === i)
    .forEach(n => { const f = findField(read.fields, n); if (!f || (f.resource_subtype || f.type) !== 'date') missing.push('date field ' + n); });
  const choices = CHOICES(code);
  AW.CREATE_FIELDS.filter(n => n !== AW.POINT_FIELD || MK.pointPerson(code)).forEach(n => {
    const f = findField(read.fields, n);
    if (!f) { missing.push('field ' + n); say('  ' + n + ': MISSING'); return; }
    const all = (f.enum_options || []).filter(x => x.enabled !== false).map(x => x.name);
    say('  ' + n + ' (' + (f.resource_subtype || f.type) + ')' + (all.length ? ': ' + all.join(' | ') : ''));
    (choices[n] || []).forEach(c => { try { AW.optionGid(f, c); } catch (e) { missing.push(n + ' choice "' + c + '"'); } });
  });
  say(missing.length ? 'NOT as the desktop app expects:\n' + missing.map(m => '  - ' + m).join('\n') : 'Every section, field and choice the desktop app uses is there.');
  return { ok: !missing.length, missing };
}

const linesOf = r => ['  Status: ' + (r.status || '(none)') + (r.completed ? ', completed' : ''), '  In: ' + (r.places.map(p => p.project + ' / ' + (p.section || '(no section)')).join('; ') || 'no project'),
  '  ' + countOf(r.subtasks.length, 'subtask') + ', ' + countOf(r.followers.length, 'follower') + ', ' + countOf(r.comments, 'comment')];
const spot = r => JSON.stringify([r.status, r.completed, r.places.map(p => p.gid).sort()]);
const totals = r => [r.subtasks.length, r.followers.length, r.comments];

async function task(gid, o) {
  const read = () => AW.stageRecord(o.call, gid, '', { full: true }), looks = [];
  const show = (at, r) => { looks.push({ at, record: r }); o.say(at); linesOf(r).forEach(o.say); };
  const first = await read();
  show('Now', first);
  if (!o.watch) return { ok: true, looks };
  o.say('Waiting for the move. Nothing here makes it.');
  let moved = false;
  for (let t = 0; t < WAIT_S && !moved; t += POLL_S) { await o.sleep(POLL_S * 1000); moved = spot(await read()) !== spot(first); }
  if (!moved) { o.say('Nobody moved it in ten minutes. Run this again when they are ready.'); return { ok: false, looks }; }
  let at = 0;
  for (const s of LOOKS) {
    await o.sleep((s - at) * 1000); at = s;
    const r = await read(), a = totals(first), b = totals(r);
    show((s < 60 ? s + ' seconds' : s / 60 + ' minutes') + ' after the move', r);
    o.say('  Since before: ' + ['subtasks', 'followers', 'comments'].map((w, i) => (b[i] >= a[i] ? '+' : '') + (b[i] - a[i]) + ' ' + w).join(', '));
  }
  return { ok: true, looks };
}

async function look(o) {
  const x = { cfg: o.cfg, call: getOnly(o.call), watch: !!o.watch, say: o.say || console.log, sleep: o.sleep || (ms => new Promise(r => setTimeout(r, ms))) };
  return MK.get(o.what) ? market(o.what, x) : task(String(o.what), x);
}

async function main(argv, deps) {
  const d = deps || {}, a = argv || [], isTask = /^\d{6,}$/.test(a[0] || '');
  if (!(a.length === 1 && (isTask || MK.get(a[0]))) && !(a.length === 2 && isTask && a[1] === 'watch')) throw new Error(USAGE);
  let cfg = d.cfg, call = d.call;
  if (!call) { cfg = require('./config.js').loadConfig(); call = AW.creatorCaller(cfg); }
  if (!call) throw new Error('Asana is not signed in on this computer.');
  return look({ what: a[0], watch: a[1] === 'watch', cfg, call, say: d.say, sleep: d.sleep });
}

if (require.main === module) main(process.argv.slice(2)).then(r => process.exit(r.ok ? 0 : 1)).catch(e => { console.log(e.message); process.exit(1); });

module.exports = { look, main, getOnly, LOOKS };
