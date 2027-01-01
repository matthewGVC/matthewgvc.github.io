/* ============================================================
   The proof for starting a listing (helper/start-prove.js; R6 part 2).
     node scripts/test-start-prove.js
   Asana is a made-up stand-in here: nothing leaves this PC, the helper's home is a folder of this test's own, and the
   project numbers are made up (never a real private project's).
   ============================================================ */
const fs = require('fs'), path = require('path'), os = require('os');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-start-prove-'));
process.env.GVC_HELPER_HOME = HOME;
const SP = require('../helper/start-prove.js');
let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  if (!ok) console.log('  FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got));
}

const PRIV = '9990000000000001', REAL = '9990000000000002', NJ = '9990000000000003', FL = '9990000000000004', ME = 'u-me';
const opts = (id, names) => names.map((n, i) => ({ gid: id + i, name: n, enabled: true }));
const FIELDS = (o) => [
  { gid: 'fS', name: 'Listing Status', resource_subtype: 'enum', enum_options: opts('s', ['Active', 'In Prep to List', 'Lead']) }, { gid: 'fH', name: '🗓️ Pitch', resource_subtype: 'date' },
  { gid: 'fD', name: 'Deal Side', resource_subtype: 'enum', enum_options: opts('d', ['List Side', 'Direct', 'Buy Side', 'Landlord']) },
  { gid: 'fR', name: 'Sale/Rent', resource_subtype: 'enum', enum_options: opts('r', ['For Sale', 'For Rent']) },
  { gid: 'fT', name: '📍 State', resource_subtype: 'enum', enum_options: opts((o && o.stateId) || 't', ['New York', 'New Jersey', 'Florida']) },
  { gid: 'fC', name: '📍 City/Hood', resource_subtype: 'enum', enum_options: opts('c', ['Red Bank']) },
  { gid: 'fL', name: '🛜 Google Drive Link', resource_subtype: 'text' }, { gid: (o && o.pointGid) || 'fP', name: '🧑‍💼 Point Person', resource_subtype: 'text' }].filter(f => !(o && o.without && o.without.indexOf(f.name) !== -1));

/* a made-up Asana: users/me, the two projects, one task made on a POST, and its read-backs. o: project { privacy_setting, public, members }, mineFields,
   rule (a function that runs a moment after the task is made and may add a follower, subtask or comment) */
function asana(o) {
  o = o || {};
  const calls = [], st = { made: null, followers: [{ gid: ME, name: 'Me' }], subtasks: [], stories: [], section: 'sec1' };
  const call = async (method, p, body) => {
    const bare = p.split('?')[0];
    calls.push([method, bare, body || null]);
    if (method === 'GET' && bare === '/users/me') return { gid: ME, name: 'Me' };
    if (method === 'GET' && bare === '/projects/' + PRIV) return Object.assign({ gid: PRIV, privacy_setting: 'private', public: false, members: [{ gid: ME }] }, o.project || {});
    if (method === 'GET' && bare === '/projects/' + PRIV + '/custom_field_settings') return FIELDS(o.mineFields).map(f => ({ custom_field: f }));
    if (method === 'GET' && [REAL, NJ, FL].some(g => bare === '/projects/' + g + '/custom_field_settings')) return FIELDS(o.realFields).map(f => ({ custom_field: f }));
    if (method === 'GET' && /\/sections$/.test(bare)) return [{ gid: 'sec1', name: '🟡 In Prep to List' }].concat(o.noLeads ? [] : [{ gid: 'sec0', name: '🟠 Leads' }]);
    if (method === 'GET' && /^\/sections\/sec[01]\/tasks$/.test(bare)) return [];
    if (method === 'POST' && bare === '/tasks') { st.made = 'g-made-000111'; return { gid: st.made }; }
    if (st.made && bare === '/tasks/' + st.made) return { gid: st.made, name: '1 Test St - 4A', completed: false, followers: JSON.parse(JSON.stringify(st.followers)),
      memberships: [{ project: { gid: PRIV }, section: { gid: 'sec1', name: '🟡 In Prep to List' } }],
      custom_fields: [{ gid: 'fS', name: 'Listing Status', resource_subtype: 'enum', enum_value: { gid: 's1', name: 'In Prep to List' }, enum_options: opts('s', ['Active', 'In Prep to List']) }] };
    if (st.made && bare === '/tasks/' + st.made + '/subtasks') return JSON.parse(JSON.stringify(st.subtasks));
    if (st.made && bare === '/tasks/' + st.made + '/stories') return JSON.parse(JSON.stringify(st.stories));
    throw new Error('not a call the proof may make: ' + method + ' ' + bare);
  };
  return { call, calls, st, posts: () => calls.filter(c => c[0] === 'POST'), writes: () => calls.filter(c => c[0] !== 'GET') };
}
const cfgOf = x => Object.assign({ asana: { listings: { NYC: REAL, NJ: '9990000000000003', FL: '9990000000000004' }, posts: '9990000000000005', nested: { deep: ['9990000000000006'] } } }, x || {});
const run = async (a, extra) => {
  const said = [], naps = [], o = Object.assign({ gid: PRIV, cfg: cfgOf(), call: a.call, home: fs.mkdtempSync(path.join(HOME, 'h-')), say: s => said.push(s), sleep: async ms => { naps.push(ms); if (a.st.made && a.onNap) a.onNap(naps.length, a.st); } }, extra || {});
  let r = null, err = null;
  try { r = await SP.prove(o); } catch (e) { err = e.message; }
  return { r, err, said, naps, home: o.home };
};

(async () => {
  /* the command line takes one project number and nothing else */
  const bad = argv => { try { return SP.gidOf(argv); } catch (e) { return /one private project/.test(e.message) ? 'refused' : e.message; } };
  check('the command line takes exactly one project gid (digits)', [bad([PRIV]), bad([]), bad([PRIV, 'again']), bad(['abc']), bad(['--project', PRIV]), bad(['12'])], [PRIV, 'refused', 'refused', 'refused', 'refused', 'refused']);

  /* New Jersey and Florida (R11): a made-up house with a town, checked against that market's own project, one a day each */
  check('the command line: NJ or FL may follow the gid, nothing else', [bad([PRIV, 'NJ']), bad([PRIV, 'FL']), bad([PRIV, 'CT']), bad([PRIV, 'NJ', 'FL']), bad(['NJ'])], [PRIV, PRIV, 'refused', 'refused', 'refused']);
  {
    const home = fs.mkdtempSync(path.join(HOME, 'h-')), a = asana(), x = await run(a, { market: 'NJ', home }), f = asana(), y = await run(f, { market: 'FL', home }), again = asana(), z = await run(again, { market: 'NJ', home });
    const sent = q => { const d = q.posts()[0][2].data; return [d.name, d.projects, d.custom_fields.fD, d.custom_fields.fR, d.custom_fields.fT, d.custom_fields.fC, 'fP' in d.custom_fields]; };
    check('New Jersey: a sale of a house, with its town and no Point Person field', [x.r && x.r.ok, sent(a)], [true, ['12 Test Ln', [PRIV], 'd0', 'r0', 't1', 'c0', false]]);
    check('Florida: a rental of a house; a town its list lacks is said, and left out', [y.r && y.r.ok, sent(f), y.said.some(s => /has no Delray Beach/.test(s))], [true, ['12 Test Ln (Rental)', [PRIV], 'd3', 'r1', 't2', undefined, false], true]);
    check('each reads its own market\'s project and no other', [a, f].map(q => [REAL, NJ, FL].filter(g => q.calls.some(c => c[1].indexOf(g) !== -1))), [[NJ], [FL]]);
    check('one task a day for each market, each with its own count', [z.r.made, again.posts().length, fs.readdirSync(home).sort()], [false, 0, ['start-prove-count-fl.json', 'start-prove-count-nj.json']]);
  }
  /* a pitch (0072): a home of its own, in Leads, with a day; its own count */
  check('the command line: pitch may come last', [bad([PRIV, 'pitch']), bad([PRIV, 'NJ', 'pitch']), bad([PRIV, 'pitch', 'NJ']), bad(['pitch'])], [PRIV, PRIV, 'refused', 'refused']);
  {
    const home = fs.mkdtempSync(path.join(HOME, 'h-')), a = asana(), x = await run(a, { home, pitch: true, now: () => new Date('2026-12-31T20:00:00Z') });
    const d = ((a.posts()[0] || [])[2] || { data: { memberships: [{}], custom_fields: {} } }).data;
    check('a pitch: one task in Leads with the Lead status and its day, and its own count', [x.r && x.r.made, d.name, d.memberships[0].section, d.custom_fields.fS, d.custom_fields.fH, fs.readdirSync(home)], [true, '1 Test St - 4P', 'sec0', 's2', { date: '2026-12-31' }, ['start-prove-count-pitch.json']]);
    const b = asana({ noLeads: true }), y = await run(b, { pitch: true });
    check('a pitch: a private project with no Leads section is refused, and nothing is made', [/Leads/.test(y.err || ''), b.writes().length], [true, 0]);
    const c = asana({ realFields: { without: ['🗓️ Pitch'] }, mineFields: { without: ['🗓️ Pitch'] } }), z = await run(c), w = await run(asana({ mineFields: { without: ['🗓️ Pitch'] } }), { pitch: true });
    check('the pitch date is asked of the project for a pitch only', [z.r && z.r.ok, /Pitch is missing/.test(w.err || '')], [true, true]);
  }
  /* the real New Jersey and Florida projects have no Point Person field: that is how they are, not a fault */
  {
    const none = { without: ['🧑‍💼 Point Person'] }, says = x => x.said.filter(s => /Point Person/.test(s));
    for (const [market, name] of [['NJ', 'New Jersey'], ['FL', 'Florida']]) {
      const line = ['Asana has no Point Person field for ' + name + ' listings, so the test task is made without one.'];
      const a = asana({ realFields: none }), x = await run(a, { market }), b = asana({ realFields: none, mineFields: none }), y = await run(b, { market });
      check(name + ': no Point Person in the real project passes and says so in one line, whether or not the private one has it', [x.r && x.r.ok, says(x), y.r && y.r.ok, says(y), a.posts().length, 'fP' in ((a.posts()[0] || [])[2] || { data: { custom_fields: {} } }).data.custom_fields], [true, line, true, line, 1, false]);
      const c = asana({ realFields: { without: ['🧑‍💼 Point Person', 'Deal Side'] } }), z = await run(c, { market });
      check(name + ': any other field missing from the real project still refuses, naming only that one', [/\(Deal Side is missing\)/.test(z.err || ''), c.writes().length], [true, 0]);
      const d = asana({ realFields: none, mineFields: { without: ['🛜 Google Drive Link'] } }), w = await run(d, { market });
      check(name + ': a private project with no Drive link field: the count of the others is right', w.said.some(s => /The five other fields and their choices match\./.test(s)), true);
    }
    const n = asana({ realFields: none }), q = await run(n);
    check('New York: the same field missing from the real project still refuses', [/Point Person is missing/.test(q.err || ''), n.writes().length], [true, 0]);
  }
  /* a clean run */
  {
    const a = asana(), x = await run(a);
    check('a clean run: one task made, three looks (5, 15, 30 s after), and it passes', [x.r && x.r.ok, x.r && x.r.made, x.naps, a.posts().length], [true, true, [5000, 10000, 15000], 1]);
    check('the one write is the create call, into the private project, for the made-up listing', [a.writes().map(c => c[0] + ' ' + c[1]), a.posts()[0][2].data.name, a.posts()[0][2].data.memberships[0].project, a.posts()[0][2].data.projects], [['POST /tasks'], '1 Test St - 4A', PRIV, [PRIV]]);
    check('it never touches the real project but to read its fields', a.calls.filter(c => c[1].indexOf(REAL) !== -1).map(c => c[0] + ' ' + c[1]), ['GET /projects/' + REAL + '/custom_field_settings', 'GET /projects/' + REAL + '/sections']);
    check('every gid it prints is masked, and the task is left (no delete, no edit)', [x.said.join('\n').indexOf(PRIV), x.said.join('\n').indexOf('g-made-000111'), /\.\.\./.test(x.said.join('')) || /…/.test(x.said.join('')), a.writes().length], [-1, -1, true, 1]);
    check('its count file is its own, in the helper\'s home, at one', JSON.parse(fs.readFileSync(path.join(x.home, 'start-prove-count.json'), 'utf8')).n, 1);
    check('it writes no other file in the home (no properties row, no folder, no switch file)', fs.readdirSync(x.home), ['start-prove-count.json']);
  }
  /* Point Person lives only in the real project: the private one lacks it, so the task is made without it */
  {
    const a = asana({ mineFields: { without: ['🧑‍💼 Point Person'] } }), x = await run(a);
    const sent = a.posts()[0] && a.posts()[0][2].data.custom_fields;
    check('a text field missing from the private project only: passes, one task, and the POST body lacks it', [x.r && x.r.ok, a.posts().length, !!sent && !('fP' in sent), Object.keys(sent || {}).length], [true, 1, true, 4]);
    check('it says so in plain words', x.said.indexOf('Point Person is a field that lives only in the real project, so the test task is made without it. The six other fields and their choices match.') !== -1, true);
  }
  {
    const a = asana(), x = await run(a);
    check('with every field present the real path sends all seven fields (Drive link unsent) and no skip note', [Object.keys(a.posts()[0][2].data.custom_fields).indexOf('fP') !== -1, x.said.join('').indexOf('lives only') === -1], [true, true]);
  }
  /* skipFields in the creator: default none; only a text field; a choice field throws */
  {
    const AW = require('../helper/asana-write.js');
    const read = { fields: FIELDS(), sections: [{ gid: 'sec1', name: '🟡 In Prep to List' }] };
    const req = { market: 'NYC', type: 'resale', address: '1 Test St', unit: '4A', point_person: Object.values(require('../helper/roster.js').rosterInitials())[0] };
    const o = { initials: require('../helper/roster.js').rosterInitials(), roster: require('../helper/roster.js').roster() };
    const plain = AW.buildCreate(req, PRIV, read, o), none = AW.buildCreate(req, PRIV, read, Object.assign({ skipFields: [] }, o)), skipped = AW.buildCreate(req, PRIV, read, Object.assign({ skipFields: ['🧑‍💼 Point Person'] }, o));
    check('by default every field is sent, including the point person', 'fP' in plain.data.custom_fields && JSON.stringify(plain) === JSON.stringify(none), true);
    check('skipFields leaves only the named text field out', [Object.keys(skipped.data.custom_fields).indexOf('fP'), Object.keys(skipped.data.custom_fields).length], [-1, Object.keys(plain.data.custom_fields).length - 1]);
    const thrown = n => { try { AW.buildCreate(req, PRIV, read, Object.assign({ skipFields: [n] }, o)); return 'no throw'; } catch (e) { return /Only a text field/.test(e.message) ? 'threw' : e.message; } };
    check('a choice field (or any other name) in skipFields throws', ['Listing Status', 'Deal Side', 'Sale/Rent', '📍 State', '📍 City/Hood', 'Something else'].map(thrown), ['threw', 'threw', 'threw', 'threw', 'threw', 'threw']);
  }
  /* the single-task limit: a second run the same day refuses at the cap and makes nothing */
  {
    const a = asana(), home = fs.mkdtempSync(path.join(HOME, 'h-'));
    await run(a, { home });
    const b = asana(), y = await run(b, { home });
    check('a second run the same day makes no second task', [y.r && y.r.ok, y.r && y.r.made, b.posts().length, y.said.join(' ').indexOf('A listing was already started today') !== -1], [false, false, 0, true]);
  }
  /* each refusal, before anything is made */
  const refused = async (what, a, extra, re) => {
    const x = await run(a, extra);
    check(what + ': refused before any task is made', [re.test(x.err || ''), a.posts().length, a.writes().length], [true, 0, 0]);
    return x;
  };
  await refused('a public project', asana({ project: { public: true, privacy_setting: 'private' } }), null, /public/);
  await refused('a project private to a team', asana({ project: { privacy_setting: 'private_to_team' } }), null, /not private/);
  await refused('a project public to the workspace', asana({ project: { privacy_setting: 'public_to_workspace' } }), null, /not private/);
  await refused('a project with no privacy setting', asana({ project: { privacy_setting: undefined } }), null, /not private/);
  await refused('a project with two members', asana({ project: { members: [{ gid: ME }, { gid: 'u-other' }] } }), null, /2 members/);
  await refused('a project with no members', asana({ project: { members: [] } }), null, /0 members/);
  await refused('a project whose only member is another user', asana({ project: { members: [{ gid: 'u-other' }] } }), null, /not the token's own user/);
  {
    const a = asana(), x = await run(a, { cfg: cfgOf({ asana: { listings: { NYC: REAL }, deep: { x: [PRIV] } } }) });
    check('a gid found anywhere in cfg.asana (even nested) is refused before Asana is asked anything', [/already works in/.test(x.err), a.calls.length], [true, 0]);
  }
  await refused('a field with a different gid (the point person)', asana({ mineFields: { pointGid: 'fOther' } }), null, /different field|different gid/);
  await refused('a choice field missing from the private project (the state)', asana({ mineFields: { without: ['📍 State'] } }), null, /missing/);
  await refused('a choice field missing from the private project (the status)', asana({ mineFields: { without: ['Listing Status'] } }), null, /missing/);
  await refused('a picked choice with a different gid (the state)', asana({ mineFields: { stateId: 'zz' } }), null, /different gid/);
  {
    const a = asana(), x = await run(a, { cfg: { asana: { listings: {} } } });
    check('no New York listings project known: refused, nothing made', [/cannot be compared/.test(x.err), a.posts().length], [true, 0]);
    const b = asana(), y = await run(b, { call: null });
    check('no Asana token: refused', /no Asana token/.test(y.err), true);
  }
  /* what a rule that fires afterwards looks like */
  for (const [what, fn, re] of [['a follower', st => st.followers.push({ gid: 'u2', name: 'Teammate' }), /follower was added/], ['a subtask', st => st.subtasks.push({ gid: 'k1', name: 'Take photos', completed: false }), /subtask was made/], ['a comment', st => st.stories.push({ type: 'comment' }), /comment/]]) {
    const a = asana(); a.onNap = (n, st) => { if (n === 2) fn(st); };
    const x = await run(a);
    check('quiet fails when ' + what + ' appears by the second look', [x.r.ok, x.r.differences.some(d => re.test(d)), a.posts().length], [false, true, 1]);
  }
  {
    const a = asana(); a.st.subtasks.push({ gid: 'k0', name: 'Take photos', completed: false });
    const x = await run(a);
    check('a subtask already there at once (the rule fired on creation) fails the proof', [x.r.ok, x.r.differences.some(d => /Right away/.test(d))], [false, true]);
  }
  /* the file itself */
  {
    const src = fs.readFileSync(path.join(__dirname, '..', 'helper', 'start-prove.js'), 'utf8'), code = src.slice(src.indexOf("'use strict'"));
    check('the file holds no write verb, no Asana address and no raw caller', [/'(POST|PUT|PATCH|DELETE)'|\b(POST|PUT|PATCH|DELETE)\b|app\.asana\.com|asanaCall|\bfetch\(/.test(code), /\bfs\./.test(code)], [false, false]);
    { const SP = require('../helper/start-prove.js'), seen = [], c = Object.assign(async (...x) => { seen.push(x); return 7; }, { telling: () => null }), o = SP.own(c); check('the proof\'s own count can\'t be replaced by a press', [o.telling, require('../helper/notices.js').telling(o, 'x') === o, await o('GET', '/a', 1), seen], [undefined, true, 7, [['GET', '/a', 1]]]); }
    check('no project number is written in the file', /\b\d{12,}\b/.test(src), false);
    const repoText = ['helper/start-prove.js', 'scripts/test-start-prove.js', 'helper/README.md', 'CLAUDE.md', '.claude/rules/new-listings-and-folders.md'].map(f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).join('\n');
    check('the files name only this test\'s made-up numbers', (repoText.match(/\b\d{12,}\b/g) || []).filter(n => !(n.length === 16 && n.startsWith('9990')) && !/^12\d{14}$/.test(n)), []);
  }
  if (fail) { console.log(pass + ' passed, ' + fail + ' failed'); process.exit(1); }
  console.log(pass + ' passed');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
