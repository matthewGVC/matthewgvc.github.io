/* ============================================================
   START PROVE — the proof that making a new listing's Asana task works and is quiet (R6, part 2).

     node helper/start-prove.js <project gid>            a New York sale, "1 Test St - 4A"
     node helper/start-prove.js <project gid> NJ         a New Jersey sale of a made-up house with a town, "12 Test Ln" (R11)
     node helper/start-prove.js <project gid> FL         a Florida rental of the same made-up house with a town
     … pitch                                             the same, as a pitch (0072): a made-up home of its own in Leads, with today as its day

   Matt makes a PRIVATE Asana project with himself as its only member (the token's own user) and gives its gid here, on the
   command line only: it is never kept in the repo, a test, a log or the helper's config, and this script refuses any gid it
   finds anywhere in `cfg.asana` (so the real listings projects can never be named). It then:
     1. reads /users/me and the project, and refuses unless the project is exactly private (not "private_to_team", not
        public) with exactly one member, who is that user;
     2. reads the custom fields of the private project and of that market's real listings project (reads only) and refuses
        unless the fields the creator fills (seven, and the pitch's day for a pitch), and the options it picks, have the same gids in both. One exception: a TEXT
        field that lives only in the real project (Asana keeps the Point Person field to the project that made it) may be
        missing from the private one; the test task is then made without it and the two bodies are compared without it.
        Point Person is not looked for where the real project has none (markets.js pointPerson: New Jersey, Florida); one line says so.
        A missing choice field, a different gid, or any other field missing from the real project still refuses;
     3. makes ONE task, through the same creator the helper uses (createListingTask in asana-write.js: its own count
        file for each market, start-prove-count.json, -nj and -fl, and -pitch after those for a pitch, with a cap of one a day), for that made-up listing;
     4. instead of the sync, reads the task back at 0 s and then 5, 15 and 30 s later, and passes only if no follower,
        subtask or comment appeared (Asana's own rules, if any, fire in those seconds).
   The task is left in the private project: nothing is edited, moved or deleted. It writes no database row, no
   properties row and no folder, makes at most one task a run, and prints every gid masked.
   Nothing here can write by itself: this file holds no Asana address and no write verb; the one write is the creator's.

     prove({ gid, market, pitch, cfg, call, home, say, sleep, now }) → { ok, made, looks, differences }
     main(argv, deps)   the command line; deps are a test's stand-ins
   ============================================================ */
'use strict';

const path = require('path');
const AW = require('./asana-write.js');
const ROSTER = require('./roster.js');
const MK = require('../assets/js/markets.js');
const { differences } = require('./stage-prove.js');
const { findField } = require('./asana/allow.js');

const LOOKS = [5, 15, 30];   // seconds after the task is made
/* the made-up listing each market's proof makes; the towns are only examples of ones Asana's City/Hood list is likely to hold */
const ASKS = {
  NYC: { market: 'NYC', type: 'resale', address: '1 Test St', unit: '4A' },
  NJ: { market: 'NJ', type: 'resale', address: '12 Test Ln', unit: null, town: 'Red Bank' },
  FL: { market: 'FL', type: 'rental', address: '12 Test Ln', unit: null, town: 'Delray Beach' }
};
/* a pitch's own home there, so it never meets the listing's */
const PITCH_HOME = { NYC: { unit: '4P' }, NJ: { address: '14 Test Ln' }, FL: { address: '14 Test Ln' } };
const USAGE = 'node helper/start-prove.js <project gid> [NJ|FL] [pitch]   (the gid of a private Asana project with only you in it)';
const mask = g => { const s = String(g == null ? '' : g); return s.length <= 5 ? '…' : s.slice(0, 2) + '…' + s.slice(-3); };

/* every string and number anywhere inside a config value, so a gid cannot hide in a nested object */
function everyValue(x, out) {
  out = out || [];
  if (x && typeof x === 'object') Object.keys(x).forEach(k => everyValue(x[k], out));
  else if (x !== null && x !== undefined) out.push(String(x));
  return out;
}

function gidOf(argv) {
  const a = (argv || []).slice();
  if (a.length > 1 && a[a.length - 1] === 'pitch') a.pop();
  if (a.length === 2 && ['NJ', 'FL'].indexOf(a[1]) !== -1) a.pop();
  if (a.length !== 1 || !/^\d{6,}$/.test(a[0])) throw new Error('This proof takes one private project\'s gid and nothing else.\n' + USAGE);
  return a[0];
}

async function prove(o) {
  const say = o.say || console.log, call = o.call, cfg = o.cfg || {}, gid = String(o.gid || '');
  const sleep = o.sleep || (ms => new Promise(r => setTimeout(r, ms)));
  if (!/^\d{6,}$/.test(gid)) throw new Error('This proof takes one private project\'s gid.\n' + USAGE);
  const market = o.market || 'NYC', pitch = o.pitch === true;
  const ask = !Object.prototype.hasOwnProperty.call(ASKS, market) ? null : !pitch ? ASKS[market] : Object.assign({}, ASKS[market], PITCH_HOME[market], { pitch: true, pitch_on: new Date(o.now ? +(typeof o.now === 'function' ? o.now() : new Date(o.now)) : Date.now()).toISOString().slice(0, 10) });
  if (!ask) throw new Error('The market is NJ or FL.\n' + USAGE);
  const where = MK.name(market);
  if (!o.home) throw new Error('The helper\'s home folder is not known.');
  if (typeof call !== 'function') throw new Error('The helper has no Asana token, so there is nothing to prove with.');

  /* the guards, before anything is made */
  if (everyValue(cfg.asana).indexOf(gid) !== -1) throw new Error('Project ' + mask(gid) + ' is one the helper already works in (it is in its Asana settings). The proof runs on a private project only. Nothing was done.');
  const me = await call('GET', '/users/me?opt_fields=gid,name');
  if (!me || !me.gid) throw new Error('Asana did not say who the token belongs to. Nothing was done.');
  const proj = await call('GET', '/projects/' + encodeURIComponent(gid) + '?opt_fields=privacy_setting,public,members.gid,owner.gid');
  if (!proj) throw new Error('Asana did not return project ' + mask(gid) + '. Nothing was done.');
  if (proj.privacy_setting !== 'private') throw new Error('Project ' + mask(gid) + ' is not private (it is "' + String(proj.privacy_setting) + '"). The proof runs on a private project with only you in it. Nothing was done.');
  if (proj.public === true) throw new Error('Project ' + mask(gid) + ' is public. Nothing was done.');
  const members = (proj.members || []).map(m => String(m && m.gid));
  if (members.length !== 1) throw new Error('Project ' + mask(gid) + ' has ' + members.length + ' members; it must have exactly one, you. Nothing was done.');
  if (members[0] !== String(me.gid)) throw new Error('Project ' + mask(gid) + '\'s one member is not the token\'s own user. Nothing was done.');

  /* the same fields as the real project: reads only */
  const realGid = cfg.asana && cfg.asana.listings && cfg.asana.listings[market];
  if (!realGid) throw new Error('The helper does not know the ' + where + ' listings project, so the fields cannot be compared. Nothing was done.');
  const mine = await AW.readProject(call, gid), real = await AW.readProject(call, String(realGid));
  const req = Object.assign({}, ask, { point_person: Object.keys(ROSTER.rosterInitials()).map(k => ROSTER.rosterInitials()[k])[0] });
  const initials = ROSTER.rosterInitials(), roster = ROSTER.roster();
  const differs = [], skip = [], names = AW.CREATE_FIELDS.filter(n => (n !== AW.POINT_FIELD || MK.pointPerson(market)) && (n !== AW.PITCH_FIELD || pitch));
  names.forEach(n => {
    const x = findField(mine.fields, n), y = findField(real.fields, n);
    if (!y) { differs.push(n + ' is missing'); return; }
    if (!x) {
      if ((y.resource_subtype || y.type) === 'text' && AW.CHOICE_FIELDS.indexOf(n) === -1) skip.push(n); else differs.push(n + ' is missing');
      return;
    }
    if (String(x.gid) !== String(y.gid)) differs.push(n + ' is a different field');
  });
  if (differs.length) throw new Error('The private project\'s fields are not the real project\'s (' + differs.join('; ') + '). Nothing was done.');
  let a, b;
  try {
    a = AW.buildCreate(req, gid, mine, { initials, roster, skipFields: skip });
    b = AW.buildCreate(req, String(realGid), real, { initials, roster, skipFields: skip });
  } catch (e) { throw new Error('The private project cannot be used: ' + AW.fullReason(e) + ' Nothing was done.'); }
  const fa = a.data.custom_fields, fb = b.data.custom_fields;
  // the fields the create call fills are keyed by field gid, so equal objects mean the same fields and the same picked choices (a skipped field is in neither body)
  if (JSON.stringify(Object.keys(fa).sort().map(k => [k, fa[k]])) !== JSON.stringify(Object.keys(fb).sort().map(k => [k, fb[k]]))) throw new Error('The private project\'s fields are not the real project\'s (a choice has a different gid). Nothing was done.');

  say('The proof, on private project ' + mask(gid) + ' (one member, the token\'s own user; fields and choices match the ' + where + ' listings project).');
  if (a.townLeftOut) say('Asana\'s City/Hood list has no ' + a.townLeftOut + ', so the test task is made without a town.');
  if (!MK.pointPerson(market)) say('Asana has no Point Person field for ' + where + ' listings, so the test task is made without one.');
  if (skip.length) {
    const label = n => n.replace(/^[^A-Za-z]+/, ''), words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'];
    say(skip.map(label).join(' and ') + (skip.length === 1 ? ' is a field that lives' : ' are fields that live') + ' only in the real project, so the test task is made without ' + (skip.length === 1 ? 'it' : 'them') + '. The ' + words[names.length - skip.length] + ' other fields and their choices match.');
  }
  const countFile = path.join(o.home, 'start-prove-count' + (market === 'NYC' ? '' : '-' + market.toLowerCase()) + (pitch ? '-pitch' : '') + '.json');
  let made;
  try {
    made = await AW.createListingTask(call, { req, project: gid, countFile, dailyCap: 1, now: o.now, log: () => {}, initials, roster, skipFields: skip,
      // no database row exists to say where the task has got to: the proof keeps nothing
      onSending: async () => {}, onCreated: async () => {}, onReset: async () => {} });
  } catch (e) {
    say('The task was NOT made: ' + AW.fullReason(e));
    return { ok: false, made: false, looks: [], differences: ['The task was not made: ' + AW.fullReason(e)] };
  }
  // a test task left by an earlier run is found and taken, so nothing was made and nothing is proved
  if (made.adopted) {
    say('Nothing was made: the test task from an earlier run is still there. Delete it, or move it out of its section, and run this again.');
    return { ok: false, made: false, looks: [], differences: ['Nothing was made: an earlier test task was found.'] };
  }
  say('One task made: ' + mask(made.gid) + '. It is left where it is.');

  /* instead of the sync: read it back, at once and then 5, 15 and 30 seconds later */
  const read = () => AW.stageRecord(call, made.gid, gid);
  const start = await read();
  say('Right after it is made: ' + start.followers.length + ' follower(s), ' + start.subtasks.length + ' subtask(s), ' + start.comments + ' comment(s), status ' + (start.status || '(none)') + ', section ' + (start.section || '(none)') + '.');
  const found = [], looks = [];
  if (start.subtasks.length) found.push('Right away: ' + start.subtasks.length + ' subtask(s) already exist');
  if (start.comments) found.push('Right away: ' + start.comments + ' comment(s) already exist');
  if (start.followers.length > 1) found.push('Right away: ' + start.followers.length + ' followers (only the maker was expected)');
  let at = 0;
  for (const s of LOOKS) {
    await sleep((s - at) * 1000); at = s;
    const now = await read();
    const diffs = differences(start, now);
    looks.push({ seconds: s, status: now.status, section: now.section, differences: diffs });
    say('At ' + s + ' s the status is ' + (now.status || '(none)') + ' and the section is ' + (now.section || '(none)') + '.');
    if (diffs.length) diffs.forEach(d => { found.push('At ' + s + ' s: ' + d); say('   DIFFERENCE: ' + d); });
    else say('   Followers, subtasks, comments and completion unchanged.');
  }
  const ok = !found.length;
  say('');
  say('The task stays in the private project; nothing was edited, moved or deleted.');
  say(ok ? 'The proof was quiet: one task, 3 looks, nothing added.' : 'The proof was NOT clean. Leave the switch off and tell Matt.\n' + found.map(f => '  - ' + f).join('\n'));
  return { ok, made: true, looks, differences: found };
}

/* the proof's own count is the one that holds: createListingTask would put a person's press in its place */
const own = call => (...a) => call(...a);

async function main(argv, deps) {
  const d = deps || {};
  const gid = gidOf(argv);
  let cfg = d.cfg, home = d.home, call = d.call;
  if (!d.call) {
    cfg = require('./config.js').loadConfig();
    home = home || cfg.home || require('./config.js').home();
    call = own(require('./notices.js').proof(AW.creatorCaller(cfg), cfg, 'a proof by hand', { writes: 1, extra: 20 }));
  }
  return prove({ gid, market: argv[1] === 'pitch' ? undefined : argv[1], pitch: argv[argv.length - 1] === 'pitch', cfg, call, home, say: d.say, sleep: d.sleep, now: d.now });
}

if (require.main === module) main(process.argv.slice(2)).then(r => process.exit(r.ok ? 0 : 1)).catch(e => { console.log(e.message); process.exit(1); });

module.exports = { prove, main, own, gidOf, everyValue, mask, LOOKS };
