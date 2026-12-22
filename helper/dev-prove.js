/* ============================================================
   DEV PROVE — the proof that making a development's Asana project from its template works and is quiet (R12). Run by a person, on
   Matt's own OK, twice: the house first, then the building, which waits if the house's wasn't clean.

     node helper/dev-prove.js <template number> <team number> house|building

   Before it: Matt makes a PRIVATE team in Asana with himself as its only member (the app's own account), saves a copy of each template
   in it, and looks each copy over for assignees, followers, members and rules, because Asana doesn't let a program read a template's
   tasks. The two numbers are given here, on the command line only: never kept in the repo, a test, a log or a settings file.

   It refuses, before anything is sent, unless the team is private with that one member and the template is in it; if either number is
   one the app already works in, or a real template in start-dev.json; if the team already has a project of the same name; or if this kind
   was already sent today (dev-prove-house.json, dev-prove-building.json in the app's home, written before the send). It then makes ONE
   project, "Private test - Start a development (house)" or "(building)", private, by the same one request the app uses (projectMaker in
   asana-write.js, never sent twice), follows it for up to 30 minutes, and says how long it took, its members, dates, tasks and privacy,
   and the privacy a real one would be sent with. The project stays: Matt looks at it and deletes both when done.
   No database row, no Drive folder; every number it prints is masked; no write of its own.

     prove({ kind, template, team, cfg, home, get, instantiate, say, sleep, now }) → { ok, made (true | false | null: can't be told), found }
     argsOf(argv), main(argv, deps)   the command line; deps are a test's stand-ins
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const { everyValue, mask } = require('./start-prove.js');

const USAGE = 'node helper/dev-prove.js <template number> <team number> house|building   (a private team with only you in it)';
const LOOK_MS = 5000, GIVE_UP_MS = 30 * 60 * 1000, DAY_MS = 86400000;
const plain = s => String(s || '').trim().toLowerCase();

function argsOf(argv) {
  const a = argv || [];
  if (a.length !== 3 || !/^\d{6,}$/.test(a[0]) || !/^\d{6,}$/.test(a[1]) || a[0] === a[1] || ['house', 'building'].indexOf(a[2]) === -1) throw new Error('This proof takes a template, a private team, and house or building.\n' + USAGE);
  return { template: a[0], team: a[1], kind: a[2] };
}

async function prove(o) {
  const { template, team, kind } = argsOf([o.template, o.team, o.kind]);
  const say = o.say || console.log, now = o.now || Date.now, sleep = o.sleep || (ms => new Promise(r => setTimeout(r, ms)));
  const stop = t => new Error(t + ' Nothing was sent.');
  if (!o.home || typeof o.get !== 'function' || typeof o.instantiate !== 'function') throw stop('The app\'s settings or its Asana token aren\'t there.');
  const read = async (p, fields, more) => {
    try { return await o.get(p, Object.assign({ opt_fields: fields }, more ? {} : { limit: null }), more ? { maxPages: 5 } : undefined); }
    catch (e) { throw stop(e.message + '.'); }
  };

  /* the guards */
  if ([template, team].some(g => everyValue(o.cfg && o.cfg.asana).indexOf(g) !== -1)) throw stop('One of those numbers is one the app already works in.');
  let file = null;
  try { file = JSON.parse(fs.readFileSync(path.join(o.home, 'start-dev.json'), 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw stop('start-dev.json can\'t be read, so a real template can\'t be told from a copy.'); }
  if (file && everyValue(file.templates).indexOf(template) !== -1) throw stop('That is a real template, not a copy.');
  const me = (await read('/users/me', 'gid'))[0];
  const t = (await read('/teams/' + team, 'visibility'))[0];
  if (!me || !me.gid || !t) throw stop('Asana didn\'t return the account or the team.');
  if (t.visibility !== 'secret') throw stop('Team ' + mask(team) + ' is not private.');
  const members = await read('/teams/' + team + '/users', 'gid', true);
  if (members.length !== 1) throw stop('Team ' + mask(team) + ' has ' + members.length + ' members; it must have exactly one, you.');
  if (String(members[0].gid) !== String(me.gid)) throw stop('Team ' + mask(team) + '\'s one member is someone else.');
  const tpl = (await read('/project_templates/' + template, 'name,team.gid,requested_dates.gid'))[0];
  if (!tpl || !tpl.team || String(tpl.team.gid) !== team) throw stop('Template ' + mask(template) + ' is not in that team.');
  const name = 'Private test - Start a development (' + kind + ')';
  if ((await read('/teams/' + team + '/projects', 'name', true)).some(p => plain(p.name) === plain(name))) throw stop('The team already has "' + name + '". Look at it, and delete it before another run.');
  const today = new Date(now()).toISOString().slice(0, 10), mark = path.join(o.home, 'dev-prove-' + kind + '.json');
  if (fs.existsSync(mark)) {
    let was = null;
    try { was = JSON.parse(fs.readFileSync(mark, 'utf8')).day; } catch (e) { was = today; }   // a damaged mark counts as sent
    if (was === today) throw stop('This one was already sent today.');
  }

  /* the one send */
  const data = { name, team, privacy_setting: 'private', is_strict: true };
  if ((tpl.requested_dates || []).length) data.requested_dates = [{ gid: '1', value: new Date(now() + 30 * DAY_MS).toISOString().slice(0, 10) }];
  fs.writeFileSync(mark, JSON.stringify({ day: today }));
  const began = now();
  let job = null, err = null;
  try { job = await o.instantiate(template, data); } catch (e) { err = e; }
  const end = (made, t2) => { say(t2); say('The proof was NOT clean. Leave the switch off and tell Matt.'); return { ok: false, made, found: [t2] }; };
  if (err && err.status >= 400 && err.status < 500 && err.status !== 408) return end(false, 'Asana refused (' + err.status + '), so no project was made.');
  if (err || !job || !/^\d+$/.test(String(job.gid || ''))) return end(null, 'Asana gave no plain answer, so the project may have been made. Look in the team before another run.');
  say('Sent once. Asana is making it.');
  let project = null;
  while (!project) {
    if (now() - began >= GIVE_UP_MS) return end(null, 'Asana was still making it after 30 minutes. Look in the team before another run.');
    await sleep(LOOK_MS);
    let j = null;
    try { j = (await o.get('/jobs/' + job.gid, { opt_fields: 'status,new_project.gid', limit: null }))[0]; } catch (e) { continue; }   // looked at again
    if (j && j.status === 'failed') return end(null, 'Asana took the request and then says it failed. Look in the team before another run.');
    if (j && j.status === 'succeeded') { if (!j.new_project) return end(null, 'Asana says it is done and names no project. Look in the team.'); project = String(j.new_project.gid); }
  }
  const took = Math.round((now() - began) / 1000);

  /* what came out */
  let p, tasks;
  try {
    p = (await o.get('/projects/' + project, { opt_fields: 'name,privacy_setting,team.gid,members.gid,followers.gid,start_on,due_on', limit: null }))[0];
    tasks = await o.get('/projects/' + project + '/tasks', { opt_fields: 'assignee.gid,due_on' }, { maxPages: 10 });
  } catch (e) { return end(true, 'The project was made (' + mask(project) + '), but it couldn\'t be read back: ' + e.message + '.'); }
  const others = list => (list || []).filter(m => String(m && m.gid) !== String(me.gid)).length, n = (x, w) => x + ' ' + w + (x === 1 ? '' : 's');
  const given = tasks.filter(x => x.assignee).length, found = [];
  say('It took ' + n(took, 'second') + '. Project ' + mask(project) + ', "' + p.name + '".');
  say(n((p.members || []).length, 'member') + ', ' + n(tasks.length, 'task') + ', ' + tasks.filter(x => x.due_on).length + ' with a date. It runs from ' + (p.start_on || 'no day') + ' to ' + (p.due_on || 'no day') + (data.requested_dates ? '; the day sent was ' + data.requested_dates[0].value : '; the template asks for no day') + '.');
  say('Its privacy is ' + p.privacy_setting + '. ' + (file && file.privacy ? 'A real one would be sent with ' + file.privacy + '.' : 'There is no privacy value in start-dev.json yet, so a real one could not be sent.'));
  if (p.privacy_setting !== 'private') found.push('it is not private');
  if (!p.team || String(p.team.gid) !== team) found.push('it is in another team');
  if (others(p.members)) found.push('it has ' + n((p.members || []).length, 'member'));
  if (others(p.followers)) found.push(n(others(p.followers), 'other person').replace('persons', 'people') + ' follow it');
  if (given) found.push(n(given, 'task') + (given === 1 ? ' is' : ' are') + ' given to someone');
  if (!tasks.length) found.push('it has no tasks');
  say('It stays in the team. Look at it in Asana, at its tasks\' dates and at your inbox, and delete it when you are done.');
  say(found.length ? 'The proof was NOT clean: ' + found.join('; ') + '. Leave the switch off and tell Matt.' : 'The proof was clean.' + (kind === 'house' ? ' The building is next.' : ''));
  return { ok: !found.length, made: true, found };
}

async function main(argv, d) {
  const a = argsOf(argv);
  if (d) return prove(Object.assign({}, d, a));
  const cfg = require('./config.js').loadConfig(), asana = require('./asana/client.js').createAsana(cfg);
  return prove(Object.assign(a, { cfg, home: cfg.home || require('./config.js').home(), get: asana.get, instantiate: require('./asana-write.js').projectMaker(cfg) }));
}

if (require.main === module) main(process.argv.slice(2)).then(r => process.exit(r.ok ? 0 : 1)).catch(e => { console.log(e.message); process.exit(1); });

module.exports = { prove, main, argsOf };
