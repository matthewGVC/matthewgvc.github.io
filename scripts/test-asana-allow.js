/* ============================================================
   Tests for the Asana reader's front door (helper/asana/): the GET-only
   client, the field allowlist and the dry-run report, against made-up data
   (helper/fixtures/synthetic/asana/). Nothing here touches the real Asana.

   Plain Node:  node scripts/test-asana-allow.js
   ============================================================ */
'use strict';

// never this computer's own helper settings
process.env.GVC_HELPER_HOME = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'gvc-asana-'));
const fs = require('fs'), path = require('path'), os = require('os');
const allow = require('../helper/asana/allow.js');
const { createAsana } = require('../helper/asana/client.js');
const { recordKept } = require('../helper/asana/record.js');
const { dryRun } = require('../helper/asana-sync.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const FIX = path.join(__dirname, '..', 'helper', 'fixtures', 'synthetic', 'asana');
const fx = f => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));

/* ---------- a fake Asana that serves the made-up files ---------- */
function fixtureFetch(log) {
  return async (url, init) => {
    const u = new URL(url);
    if (log) log.push({ url: String(url), init });
    const send = (body, status) => ({ ok: !status || status < 400, status: status || 200, headers: { get: () => null }, json: async () => body });
    let m;
    if (u.pathname.endsWith('/users/me')) return send(fx('me.json'));
    if ((m = u.pathname.match(/\/projects\/(\d+)\/tasks$/))) {
      const f = 'tasks-' + m[1] + '.json';
      if (fs.existsSync(path.join(FIX, f))) return send(fx(f));
      return send({ data: [], next_page: null });
    }
    return send({ errors: [{ message: 'not found' }] }, 404);
  };
}

const field = (name, v) => Object.assign({ name, display_value: null, number_value: null, date_value: null, enum_value: null, multi_enum_values: null }, v);

(async () => {
  /* ---------- keepTask ---------- */
  const raw = {
    gid: '1', name: '3 Example Ave - 4C', completed: false, completed_at: null, due_on: '2026-11-01', modified_at: 'm', created_at: 'c',
    assignee: { name: 'Agent A' }, notes: 'secret', html_notes: '<b>secret</b>', permalink_url: 'https://app.asana.com/0/1/1',
    memberships: [{ project: { gid: '777' }, section: { name: 'Other' } }, { project: { gid: '555' }, section: { name: 'Active' } }],
    parent: null,
    custom_fields: [
      field('Listing Status', { enum_value: { name: 'Active' }, display_value: 'Active' }),
      field('💵 Current Price', { number_value: 2250000, display_value: '2250000' }),
      field('🗓️ Listing Date', { date_value: { date: '2026-09-01' } }),
      field('ℹ️ Property Type', { multi_enum_values: [{ name: 'Condo' }, { name: 'Co-op' }] }),
      field('📍 City/Hood', { display_value: null }),
      field('👤 Client 1', { display_value: 'Pat Madeup' }),
      field('💵 GCI $', { number_value: 41250 }),
      field('💵 Contract Price', { number_value: 2175000 }),
      field('🧑‍💼 Source of Business', { display_value: 'Past client' })
    ]
  };
  const t = allow.keepTask(raw, '555');
  const dump = JSON.stringify(t);
  ['Client', 'GCI', 'Contract', 'Source of Business', 'secret', 'Pat Madeup', '41250', '2175000'].forEach(w =>
    check('keepTask drops forbidden fields: ' + w, dump.indexOf(w) === -1, true));
  check('keepTask keeps Listing Status', t.fields['Listing Status'], 'Active');
  // Asana's real field is spelled with two spaces after the icon ("ℹ️  Acreage", seen 2026-10-21)
  check('keepTask ignores extra spaces in field names',
    allow.keepTask({ gid: '1', name: 'x', custom_fields: [{ name: 'ℹ️  Acreage', number_value: 0.35 }] }).fields['ℹ️ Acreage'], 0.35);
  check('keepTask keeps Current Price', t.fields['💵 Current Price'], 2250000);
  check('keepTask keeps a date', t.fields['🗓️ Listing Date'], '2026-09-01');
  check('keepTask keeps a multi-select as a list', t.fields['ℹ️ Property Type'], ['Condo', 'Co-op']);
  check('keepTask: an empty kept field is present and null', t.fields['📍 City/Hood'], null);
  check('keepTask: a kept field the task lacks is absent', '🗓️ AO Date' in t.fields, false);
  check('keepTask picks the section of the asked project', [t.section, t.projectGid], ['Active', '555']);
  check('keepTask shape', Object.keys(t), ['gid', 'name', 'completed', 'completedAt', 'dueOn', 'modifiedAt', 'createdAt', 'assignee', 'section', 'projectGid', 'parentGid', 'permalink', 'fields']);
  check('keepTask assignee is a name', t.assignee, 'Agent A');
  {
    const of = (f, assignee) => f(Object.assign({ gid: '1', name: 'x' }, assignee === undefined ? {} : { assignee }));
    for (const [what, f] of [['keepTask', allow.keepTask], ['keepSubtask', allow.keepSubtask]])
      check(what + ': the account that has it, null for nobody, and no key when the read did not carry it', [of(f, { gid: '77', name: 'A' }).assigneeGid, of(f, null).assigneeGid, 'assigneeGid' in of(f), 'assigneeGid' in of(f, { name: 'A' })], ['77', null, false, false]);
    check('the reads ask for the account', [/\bassignee\.gid\b/.test(allow.TASK_FIELDS), /assignee\.gid/.test(fs.readFileSync(path.join(__dirname, '..', 'helper', 'asana', 'read.js'), 'utf8').match(/const SUBTASK_FIELDS = .*/)[0])], [true, true]);
  }
  check('keepSubtask has no fields it was not given', Object.keys(allow.keepSubtask({ gid: '2', name: 's', completed: true, completed_at: 'x', due_on: null, parent: { gid: '1' }, notes: 'secret' })),
    ['gid', 'name', 'completed', 'completedAt', 'dueOn', 'assignee', 'parentGid', 'under', 'fixed']);
  check('a step that is ticked in Asana only says why, and no project is kept with it', [{}, { resource_subtype: 'approval' }, { num_subtasks: 3, memberships: [{ project: { gid: '701', name: 'secret' } }] }, { memberships: [] }].map(o => { const k = allow.keepSubtask(Object.assign({ gid: '2', name: 's' }, o)); return [k.under, k.fixed, /701|secret/.test(JSON.stringify(k))]; }),
    [[0, null, false], [0, 'approval', false], [3, 'elsewhere', false], [0, null, false]]);
  check('every opt_fields entry avoids notes and text', /notes|html_text|\btext\b|attachments/.test(allow.TASK_FIELDS + allow.SUBTASK_SCHEDULE_FIELDS), false);

  /* ---------- keepScheduleTask (D110) ---------- */
  const work = allow.keepScheduleTask({ gid: '20', name: 'Framing', completed: false, completed_at: null, start_on: '2026-05-08', due_on: '2026-06-15',
    resource_subtype: 'default_task', dependencies: [{ gid: '19' }, { gid: '18' }], parent: { gid: '10' }, permalink_url: 'https://app.asana.com/0/0/20',
    assignee: { name: 'Agent A' }, notes: 'secret', custom_fields: [field('💵 Contract Price', { number_value: 9 })] });
  check('keepScheduleTask shape', work, { gid: '20', name: 'Framing', section: null, parentGid: '10', startOn: '2026-05-08', dueOn: '2026-06-15',
    completed: false, completedAt: null, milestone: false, deps: ['19', '18'], link: 'https://app.asana.com/0/0/20' });
  const shown = name => [allow.keepScheduleTask({ gid: '21', name }).name, allow.keepSubtask({ gid: '21', name }).name, allow.keepTask({ gid: '21', name }).name];
  [['Create Account / Pin 00000 & Request Disconnect', 'Create Account / Pin & Request Disconnect'], ['Authorized users + Pin (0000)', 'Authorized users + Pin'],
    ['Account number: 000-111-22 closed', 'Account number'], ['Passcode is 000000', 'Passcode'], ['Password: Sample0!', 'Password'], ['Password sample00', 'Password'], ['Pin - 0000 & go', 'Pin & go'], ['Pin code 0000', 'Pin code'], ['Pincode 00 00 00', 'Pincode'], ['Password: ,ab;0 & go', 'Password & go'], ['Acct SAMPLE-00-AB-00', 'Acct'], ['Set up (Pin 0000)', 'Set up (Pin)'], ['Account#00000', 'Account#'], ['Pin (0', 'Pin (0'], ['Password-Sample0!', 'Password'], ['Pinned 1050 Park - 13C', 'Pinned 1050 Park - 13C'], ['Passcode # 000000', 'Passcode'], ['Password: two words & go', 'Password & go'], ['Pin: (0000)', 'Pin'], ['Pin (0000 front door)', 'Pin'], ['Account number is AB-00-CD-00', 'Account number'], ['Tile (blue) sample', 'Tile (blue) sample'], ['Done) sample', 'Done) sample'], ['Acct AB 00 CD 00', 'Acct'], ['Acct 00.00/000', 'Acct'], ['Pin #00000 & go', 'Pin & go'],
    ['Account number 0000 0000 0000', 'Account number'], ['Acct AB-000000', 'Acct'], ['Reset password for the site', 'Reset password for the site'], ['Pin light fixtures', 'Pin light fixtures'],
    ['Pinned 401 E89 - 18/19E', 'Pinned 401 E89 - 18/19E'],
    ['Pin 12 light fixtures', 'Pin 12 light fixtures'], ['Create Account 610', 'Create Account 610'], ['Spin 2026', 'Spin 2026']]
    .forEach(([typed, kept]) => check('a PIN or account number never leaves Asana: ' + kept, shown(typed), [kept, kept, kept]));
  check('a task with no name stays one with no name', shown(''), ['', '', '']);
  const ms = allow.keepScheduleTask({ gid: '30', name: 'CO received', resource_subtype: 'milestone', memberships: [{ project: { gid: '555' }, section: { name: 'Construction' } }] }, '555');
  check('keepScheduleTask: a milestone in its section, no dates', [ms.milestone, ms.section, ms.startOn, ms.dueOn, ms.deps], [true, 'Construction', null, null, []]);
  check('Zip Code is read as the kept Zip field', allow.keepTask({ gid: '3', custom_fields: [field('📍 Zip Code', { display_value: '10001' })] }).fields['📍 Zip'], '10001');

  /* ---------- keepStory ---------- */
  check('keepStory drops comments', allow.keepStory({ resource_subtype: 'comment_added', text: 'x', created_at: 'a' }), null);
  check('keepStory drops other kinds', allow.keepStory({ resource_subtype: 'assigned', text: 'x', created_at: 'a' }), null);
  check('keepStory section', allow.keepStory({ resource_subtype: 'section_changed', created_at: 'T', old_section: { name: 'Leads' }, new_section: { name: 'Active' } }),
    { type: 'section', at: 'T', from: 'Leads', to: 'Active' });
  check('keepStory Listing Status', allow.keepStory({ resource_subtype: 'enum_custom_field_changed', created_at: 'T', custom_field: { name: 'Listing Status' }, old_enum_value: { name: 'Lead' }, new_enum_value: { name: 'Active' } }),
    { type: 'status', at: 'T', from: 'Lead', to: 'Active' });
  check('keepStory drops any other field change', allow.keepStory({ resource_subtype: 'enum_custom_field_changed', created_at: 'T', custom_field: { name: '💵 Contract Price' }, new_enum_value: { name: 'x' } }), null);
  check('keepStory due date', allow.keepStory({ resource_subtype: 'due_date_changed', created_at: 'T', old_dates: { due_on: '2026-04-01' }, new_dates: { due_on: '2026-04-15' } }),
    { type: 'due', at: 'T', from: '2026-04-01', to: '2026-04-15' });
  check('keepStory ticks', [allow.keepStory({ resource_subtype: 'marked_complete', created_at: 'T' }), allow.keepStory({ resource_subtype: 'marked_incomplete', created_at: 'U' })],
    [{ type: 'complete', at: 'T', from: null, to: null }, { type: 'incomplete', at: 'U', from: null, to: null }]);
  const typed = (name, was, now) => allow.keepStory({ resource_subtype: 'date_custom_field_changed', created_at: 'T', text: 'x', custom_field: { name }, old_date_value: was && { due_on: was }, new_date_value: now && { due_on: now } });
  check('keepStory: a deal date typed, changed, and cleared', [typed('🗓️ AO Date', null, '2026-10-01'), typed('🗓️  CC Date', '2026-10-01', '2026-11-01'), typed('🗓️ Closing Date', '2026-10-01', null)],
    [{ type: 'date', at: 'T', from: null, to: '2026-10-01', key: 'acceptedOfferOn' }, { type: 'date', at: 'T', from: '2026-10-01', to: '2026-11-01', key: 'ccOn' }, { type: 'date', at: 'T', from: '2026-10-01', to: null, key: 'closedOn' }]);
  check('keepStory: only a deal\'s dates, never another date field', [typed('🗓️ Listing Date', null, '2026-10-01'), typed('🎂 Birthday', null, '1980-01-01'), allow.keepStory({ resource_subtype: 'date_custom_field_changed', created_at: 'T' })], [null, null, null]);
  check('the history is asked for with the days typed', ['old_date_value', 'new_date_value'].every(f => allow.STORY_FIELDS.split(',').includes(f)), true);
  const kept = fx('stories-sample.json').data.map(allow.keepStory).filter(Boolean);
  check('the sample history keeps only the five kept kinds', kept.map(s => s.type), ['section', 'status', 'due', 'complete']);
  check('kept stories carry no text', JSON.stringify(kept).indexOf('flexible'), -1);

  check('keepTask without memberships uses the project being read', allow.keepTask({ gid: '7', custom_fields: [] }, '555').projectGid, '555');
  check('keepLoose without memberships uses the project being read', allow.keepLoose({ gid: '8', name: 'x' }, '777').projectGid, '777');

  /* ---------- keepPerson / keepLoose ---------- */
  const person = {
    gid: 'p1', name: 'Agent A', completed: false, notes: 'private', memberships: [{ section: { name: 'Sales Agents' } }],
    custom_fields: [
      field('Title', { display_value: 'Licensed Salesperson' }), field('Agent Title', { display_value: 'a@example.com 555-0100' }),
      field('📍 State', { enum_value: { name: 'NY' } }), field('GVC Internal Team', { multi_enum_values: [{ name: 'Sales' }] }),
      field('DE Bio', { display_value: 'https://example.com/bio' }), field('Douglas Elliman', { display_value: 'https://example.com/p' }),
      field('Phone Number', { display_value: '555-0100' }), field('Birthday', { date_value: { date: '1990-01-02' } }), field('GVC Email', { display_value: 'a@example.com' })
    ]
  };
  const pk = allow.keepPerson(person);
  check('keepPerson keys', Object.keys(pk), ['gid', 'name', 'section', 'title', 'state', 'team', 'deBioUrl', 'deProfileUrl', 'past']);
  check('keepPerson values', [pk.title, pk.state, pk.team, pk.deBioUrl, pk.deProfileUrl, pk.past], ['Licensed Salesperson', 'NY', ['Sales'], 'https://example.com/bio', 'https://example.com/p', false]);
  const pd = JSON.stringify(pk);
  ['555', 'Birthday', '1990', 'Agent Title', 'a@example.com', 'private'].forEach(w => check('keepPerson drops private: ' + w, pd.indexOf(w) === -1, true));
  check('keepPerson past by section', allow.keepPerson({ gid: 'p2', name: 'Former E', completed: false, memberships: [{ section: { name: 'Past Team Members' } }], custom_fields: [] }).past, true);
  check('keepPerson team defaults to a list', allow.keepPerson({ gid: 'p3', name: 'X', memberships: [], custom_fields: [] }).team, []);
  check('keepLoose shape', allow.keepLoose({ gid: 'l1', name: 'Render', due_on: '2026-09-01', completed_at: 'c', assignee: { name: 'Agent A' }, notes: 'secret',
    memberships: [{ project: { gid: '321' }, section: { name: 'x' } }] }),
    { gid: 'l1', name: 'Render', projectGid: '321', dueOn: '2026-09-01', completedAt: 'c', assignee: 'Agent A' });

  /* ---------- missingKept ---------- */
  const tasks = [allow.keepTask(raw, '555')];
  check('missing kept field lists names no task has', allow.missingKept(tasks).includes('Listing Status'), false);
  check('missing kept field: renamed field shows up',
    allow.missingKept([allow.keepTask({ gid: '9', custom_fields: [field('Status', { display_value: 'Active' })] })]).includes('Listing Status'), true);
  check('missing kept field: lacking Listing Status', allow.missingKept([{ fields: { 'Sale/Rent': 'Sale' } }]).includes('Listing Status'), true);
  check('missing kept field: only Listing Status when the rest are present',
    allow.missingKept([{ fields: allow.KEPT_FIELDS.filter(n => n !== 'Listing Status').reduce((o, n) => (o[n] = null, o), {}) }]), ['Listing Status']);
  check('missing kept field: no tasks, nothing to judge', allow.missingKept([]), []);

  /* ---------- client ---------- */
  const files = fs.readdirSync(path.join(__dirname, '..', 'helper', 'asana')).map(f => fs.readFileSync(path.join(__dirname, '..', 'helper', 'asana', f), 'utf8'))
    .concat([fs.readFileSync(path.join(__dirname, '..', 'helper', 'asana-sync.js'), 'utf8'), fs.readFileSync(path.join(__dirname, '..', 'helper', 'asana-events.js'), 'utf8')]);
  // C3: no write verb anywhere in these files, as a whole word in capitals (a comment saying so counts too)
  const writeVerb = src => /\b(POST|PUT|PATCH|DELETE)\b/.test(src);
  check('the write-verb check catches a verb kept in a variable', writeVerb("const verb = 'POST'; fetch(u, { method: verb })"), true);
  check('the write-verb check catches DELETE in a comment', writeVerb('// sends DELETE to clear it'), true);
  check('the write-verb check ignores lower-case words', writeVerb('post a note, put it back, patch it up, delete nothing'), false);
  files.forEach((src, i) => {
    check('no POST, PUT, PATCH or DELETE in helper/asana/ or asana-sync.js #' + i, writeVerb(src), false);
    check('client is GET-only (verb strings) #' + i, /method:\s*['"](POST|PUT|PATCH|DELETE)/i.test(src), false);
    check('client is GET-only (calls) #' + i, /\.(post|put|patch|delete)\(/i.test(src), false);
  });
  check('client has helper files to scan', files.length >= 3, true);
  // the only helper files that change Asana: the team's edits and the name fix (stage 2), both beside
  // helper/asana/, never in it. A file is a writer when it names Asana's address or its shared request.
  const helperDir = path.join(__dirname, '..', 'helper');
  const writers = fs.readdirSync(helperDir).filter(f => f.endsWith('.js')).filter(f => {
    const src = fs.readFileSync(path.join(helperDir, f), 'utf8');
    return /app\.asana\.com|asanaCall/.test(src) && writeVerb(src);
  });
  check('only asana-backfill.js, asana-name-fix.js, asana-write.js and ask-tasks.js write to Asana', writers, ['asana-backfill.js', 'asana-name-fix.js', 'asana-write.js', 'ask-tasks.js']);
  // ask-tasks.js (0098): one new task in Creative Requests, and one field of one it made; nothing else, ever
  { const src = fs.readFileSync(path.join(helperDir, 'ask-tasks.js'), 'utf8');
    check('ask-tasks.js makes a task and changes one, never deletes, comments, follows or moves', [(src.match(/'(POST|PUT|PATCH|DELETE)'/g) || []).sort(), /\/stories|addFollowers|followers|setParent|addProject|addTask/.test(src), /app\.asana\.com|\bfetch\(/.test(src)], [["'POST'", "'PUT'"], false, false]); }
  // talk-write.js writes too (an assignee, a comment), through the labelled caller asana-write.js hands it: it makes none of its own, and only these two files load it
  check('talk-write.js has no writing caller of its own', /app\.asana\.com|asanaCall\(|asanaCaller\(/.test(fs.readFileSync(path.join(helperDir, 'talk-write.js'), 'utf8')), false);
  check('only the writer and the runner load talk-write.js', fs.readdirSync(helperDir).filter(f => f.endsWith('.js') && /require\('\.\/talk-write\.js'\)/.test(fs.readFileSync(path.join(helperDir, f), 'utf8'))), ['asana-write.js', 'runner.js']);
  check('the backfill CLI is not a writer (no write verb in it)', fs.existsSync(path.join(helperDir, 'backfill.js')) && !writeVerb(fs.readFileSync(path.join(helperDir, 'backfill.js'), 'utf8')), true);
  /* never more than 50 told at once (helper/notices.js): every file that takes a caller that can write says who is asking, or only reads. A new file
     fails here until it does one or the other. This looks at whole files: a write with no label inside a file that labels others is caught by `strict` in
     test-dev-asks.js when a test runs it, and always by the real caller, which refuses it */
  {
    const walk = d => fs.readdirSync(d, { withFileTypes: true }).reduce((l, e) => l.concat(e.isDirectory() ? (/node_modules|fixtures/.test(e.name) ? [] : walk(path.join(d, e.name))) : /\.js$/.test(e.name) ? [path.join(d, e.name)] : []), []);
    const src = f => fs.readFileSync(f, 'utf8'), name = f => path.relative(helperDir, f).replace(/\\/g, '/');
    const takers = walk(helperDir).filter(f => /\b(asanaCall|asanaCaller|folderCaller|creatorCaller|stageCaller)\(|\b(folderCaller|creatorCaller|asanaCaller|stageCaller)\b(?!\s*[:,(])/.test(src(f))).map(name);
    const says = f => /\bNT\.(telling|press|app)\(|notices\.js'\)\.proof\(|\bNT\.proof\(|\bproof\(/.test(src(path.join(helperDir, f)));
    const READS = ['asana-backfill.js', 'dev-asks-prove.js', 'history-import.js', 'notices.js', 'stage-look.js'];   // asana-backfill.js: backfill.js and zip-fill.js label its calls
    check('every file with a caller that can write says who is asking', takers.filter(f => READS.indexOf(f) === -1 && !says(f)), []);
    check('the ones that only read have no write of their own', READS.filter(f => f !== 'asana-backfill.js' && /call\(\s*['"](POST|PUT|DELETE)/.test(src(path.join(helperDir, f)))), []);
    { const at = f => src(path.join(helperDir, f + '-prove.js')), gate = f => +(/\{ writes: (\d+)/.exec(at(f)) || [])[1];
      check('each proof counts all the writes its own test was seen to make', ['back', 'fix', 'prep', 'stage', 'start', 'status', 'step'].map(f => gate(f)), [1, 18, 3, 1, 1, 4, 2]); }
    check('the files that take one are still found', ['dev-asks.js', 'folder-make.js', 'zip-fill.js', 'backfill.js'].filter(f => takers.indexOf(f) === -1), []);
  }
  // what is changed about a development (dev-asks.js) goes through asana-write.js's two callers and the read-only client, never its own door
  { const src = fs.readFileSync(path.join(helperDir, 'dev-asks.js'), 'utf8');
    check('dev-asks.js has no door of its own to Asana', [/app\.asana\.com|asanaCall|\bfetch\(/.test(src), /folderCaller\(cfg\)/.test(src), /creatorCaller\(cfg\)/.test(src)], [false, true, true]);
    check('dev-asks.js never deletes, comments, assigns or follows', /'DELETE'|\/stories|addFollowers|assignee|followers|setParent/.test(src), false); }
  // the backfill reaches Asana only through asana-backfill.js asanaCaller: nothing in helper/backfill/ nor the CLI
  // names asanaCall (a whole word) or Asana's API address; a task link (app.asana.com/0/0/<gid>) is not the API
  const direct = src => /\basanaCall\b|app\.asana\.com\/api/.test(src);
  check('the direct-Asana check passes asanaCaller and a task link', [direct('const call = asanaCaller(cfg)'), direct("'https://app.asana.com/0/0/' + gid")], [false, false]);
  check('the direct-Asana check catches asanaCall and the API', [direct('asanaCall({ token })'), direct('https://app.asana.com/api/1.0/tasks')], [true, true]);
  const bfDir = path.join(helperDir, 'backfill');
  const bfFiles = fs.readdirSync(bfDir).filter(f => f.endsWith('.js')).map(f => path.join(bfDir, f)).concat([path.join(helperDir, 'backfill.js')]);
  check('helper/backfill has files to scan', bfFiles.length >= 9, true);
  bfFiles.forEach(f => check('no direct Asana in ' + path.basename(f), direct(fs.readFileSync(f, 'utf8')), false));
  check('helper/asana/allow.js shares its aliases and spacing', [allow.ALIASES && allow.ALIASES['📍 Zip Code'], allow.spaced && allow.spaced('ℹ️  Acreage ')], ['📍 Zip', 'ℹ️ Acreage']);
  /* one field finder for every writer: spaces collapsed, the Zip alias, either spelling on either side */
  const ff = [{ gid: 'a', name: 'ℹ️  Acreage' }, { gid: 'z', name: '📍 Zip Code' }, { gid: 'h', name: '📍 City/Hood' }];
  check('findField: a double space after the icon is found', allow.findField && (allow.findField(ff, 'ℹ️ Acreage') || {}).gid, 'a');
  check('findField: the Zip alias, asked either way', [(allow.findField(ff, '📍 Zip') || {}).gid, (allow.findField(ff, '📍 Zip Code') || {}).gid, (allow.findField([{ gid: 'q', name: '📍 Zip' }], '📍 Zip Code') || {}).gid], ['z', 'z', 'q']);
  check('findField: case does not matter, a missing field is null', [(allow.findField(ff, '📍 city/hood') || {}).gid, allow.findField(ff, 'Listing Copy'), allow.findField(null, 'x')], ['h', null, null]);
  check('the name fix is not in helper/asana/', fs.existsSync(path.join(helperDir, 'asana', 'asana-name-fix.js')), false);
  // R6 part 2: the new-listing task is made in asana-write.js and nowhere else; the proof reaches it only through the creator and the shared reads
  check('CREATE_FIELDS: exactly the eight fields a new listing or pitch is made with, each a kept field name', [allow.CREATE_FIELDS, allow.CREATE_FIELDS.filter(n => allow.KEPT_FIELDS.indexOf(n) === -1)],
    [['Listing Status', 'Deal Side', 'Sale/Rent', '📍 State', '📍 City/Hood', '🛜 Google Drive Link', '🧑‍💼 Point Person', '🗓️ Pitch'], []]);
  const zf = fs.readFileSync(path.join(helperDir, 'zip-fill.js'), 'utf8');
  check('zip-fill.js is not a writer: no Asana address, no asanaCall and no write verb (asana-backfill.js writes for it)', [/app\.asana\.com|\basanaCall\b/.test(zf), writeVerb(zf), writers.indexOf('zip-fill.js')], [false, false, -1]);
  const sp = fs.readFileSync(path.join(helperDir, 'status-prove.js'), 'utf8');
  check('status-prove.js is not a writer either', [/app\.asana\.com|\basanaCall\b/.test(sp), writeVerb(sp), writers.indexOf('status-prove.js')], [false, false, -1]);
  const tp = fs.readFileSync(path.join(helperDir, 'step-prove.js'), 'utf8');
  check('step-prove.js is not a writer either', [/app\.asana\.com|\basanaCall\b/.test(tp), writeVerb(tp), writers.indexOf('step-prove.js')], [false, false, -1]);
  const proof = path.join(helperDir, 'start-prove.js');
  if (fs.existsSync(proof)) {
    const ps = fs.readFileSync(proof, 'utf8');
    check('start-prove.js is not a writer: no Asana address, no asanaCall and no write verb (it calls the creator and reads through the shared caller)', [/app\.asana\.com|\basanaCall\b/.test(ps), writeVerb(ps), writers.indexOf('start-prove.js')], [false, false, -1]);
  }

  const mkRes = (body, status, headers) => ({ ok: !status || status < 400, status: status || 200, headers: { get: k => (headers || {})[k.toLowerCase()] || null }, json: async () => body });
  const cfg = { asanaToken: 'tok-secret-123' };
  check('client not ready without a token', createAsana({}, { fetch: async () => mkRes({}) }).ready(), false);
  check('client ready with a token', createAsana(cfg, { fetch: async () => mkRes({}) }).ready(), true);

  const seen = [];
  const pageFetch = async (url, init) => {
    seen.push({ url: String(url), init });
    const off = new URL(url).searchParams.get('offset');
    if (!off) return mkRes({ data: Array.from({ length: 100 }, (_, i) => ({ gid: 'a' + i })), next_page: { offset: 'OFF1' } });
    return mkRes({ data: Array.from({ length: 50 }, (_, i) => ({ gid: 'b' + i })), next_page: null });
  };
  const rows = await createAsana(cfg, { fetch: pageFetch }).get('/projects/1/tasks', { opt_fields: 'name' });
  check('client pages to 150 rows', rows.length, 150);
  check('client asks 100 at a time with the token', [new URL(seen[0].url).searchParams.get('limit'), seen[0].init.headers.authorization, seen[1].url.includes('offset=OFF1')], ['100', 'Bearer tok-secret-123', true]);
  check('client sends no method (a plain GET)', seen.every(s => !s.init.method || s.init.method === 'GET'), true);
  check('client starts at the Asana API', seen[0].url.startsWith('https://app.asana.com/api/1.0/projects/1/tasks?'), true);

  // the ND Pipeline keeper: six fields by gid, the pipeline project's own section, everything else dropped
  {
    const PF = { town: 't1', state: 's1', units: 'u1', company: 'c1', estListing: 'e1', listing: 'l1' };
    const cf = (gid, name, v) => Object.assign({ gid, name }, v);
    const task = {
      gid: 'g1', name: 'Made Up Tower', completed: false, modified_at: '2026-12-01T10:00:00.000Z', start_on: '2027-01-01', due_on: '2027-02-01',
      notes: 'SECRETNOTE', html_notes: '<b>x</b>', assignee: { name: 'Pat Madeup' },
      memberships: [{ project: { gid: 'NJL' }, section: { name: 'Active' } }, { project: { gid: 'PIPE' }, section: { name: 'Imminent' } }],
      custom_fields: [
        cf('t1', '📍 City/Hood', { display_value: 'Madeup Town' }), cf('s1', '📍 State', { enum_value: { name: 'New Jersey' } }),
        cf('u1', '# of Units', { number_value: 12 }), cf('c1', 'Development Company', { display_value: 'Made Up Homes' }),
        cf('e1', '🗓️ Est. Listing Date', { date_value: { date: '2027-01-15' } }), cf('l1', '🗓️ Listing Date', { date_value: null }),
        cf('m1', 'Low Price', { number_value: 987654 }), cf('p1', 'Phone Number', { display_value: '555-0100' }),
        cf('d1', 'Developer', { display_value: 'Pat Madeup' }), cf('n1', 'ND Notes', { display_value: 'SECRETFIELDTEXT' }),
        cf('w1', 'Website', { display_value: 'https://example.com' })
      ]
    };
    const k = allow.keepPipelineTask(task, 'PIPE', PF), kd = JSON.stringify(k);
    check('keepPipelineTask shape', Object.keys(k), ['gid', 'name', 'completed', 'modifiedAt', 'startOn', 'dueOn', 'section', 'town', 'state', 'units', 'company', 'estListing', 'listing', 'side']);
    check('its Deal Side, by name, for pipeline.js to ask whose it is', [k.side, allow.keepPipelineTask({ gid: 'g3', custom_fields: [{ gid: 'z', name: ' Deal  Side ', display_value: 'Tenant' }] }, 'PIPE', PF).side], [undefined, 'Tenant']);
    check('keepPipelineTask takes the pipeline section of a task in two projects', k.section, 'Imminent');
    check('keepPipelineTask values', [k.town, k.state, k.units, k.company, k.estListing, k.listing, k.startOn, k.dueOn, k.modifiedAt, k.completed],
      ['Madeup Town', 'New Jersey', 12, 'Made Up Homes', '2027-01-15', null, '2027-01-01', '2027-02-01', '2026-12-01T10:00:00.000Z', false]);
    ['987654', '555-0100', 'Pat Madeup', 'SECRET', 'example.com'].forEach(w => check('keepPipelineTask drops: ' + w, kd.indexOf(w) === -1, true));
    check('keepPipelineTask: a task in no pipeline membership has no section', allow.keepPipelineTask({ gid: 'g2', memberships: [{ project: { gid: 'NJL' }, section: { name: 'Active' } }], custom_fields: [] }, 'PIPE', PF).section, null);
    check('PIPELINE_FIELDS is its own narrow list, exactly', allow.PIPELINE_FIELDS.split(','), ['name', 'completed', 'modified_at', 'start_on', 'due_on', 'memberships.section.name', 'memberships.project.gid',
      'custom_fields.name', 'custom_fields.display_value', 'custom_fields.number_value', 'custom_fields.date_value', 'custom_fields.enum_value.name', 'custom_fields.multi_enum_values.name']);
    check('PIPELINE_FIELDS asks for no assignee, link, created or completed time, notes or attachments', /assignee|permalink|created_at|completed_at|notes|html_text|\btext\b|attachments/.test(allow.PIPELINE_FIELDS), false);
  }

  let dupMsg = '';
  try {
    await createAsana(cfg, { fetch: async url => new URL(url).searchParams.get('offset')
      ? mkRes({ data: [{ gid: 'a1' }], next_page: null }) : mkRes({ data: [{ gid: 'a1' }], next_page: { offset: 'X' } }) }).get('/projects/1/tasks');
  } catch (e) { dupMsg = e.message; }
  check('client: a repeated gid across pages throws', dupMsg, 'Asana sent a task twice');

  // a cap on pages: three pages fit under maxPages 3, a fourth page is refused, and asking stops there
  const endless = [];
  const longFetch = async url => { endless.push(url); const n = endless.length; return mkRes({ data: [{ gid: 'p' + n }], next_page: { offset: 'O' + n } }); };
  let capMsg = '';
  try { await createAsana(cfg, { fetch: longFetch }).get('/projects/1/tasks', {}, { maxPages: 3 }); } catch (e) { capMsg = e.message; }
  check('client: a read past maxPages throws and asks no more pages', [capMsg, endless.length], ['Asana sent more than 3 pages', 3]);
  const three = [];
  const threeFetch = async () => { three.push(1); return mkRes({ data: [{ gid: 'q' + three.length }], next_page: three.length < 3 ? { offset: 'N' } : null }); };
  check('client: exactly maxPages pages is fine', (await createAsana(cfg, { fetch: threeFetch }).get('/projects/1/tasks', {}, { maxPages: 3 })).length, 3);

  let calls = 0;
  const flaky = async () => (++calls === 1 ? mkRes({}, 429, { 'retry-after': '0' }) : mkRes({ data: [{ gid: 'z' }], next_page: null }));
  check('client retries a 429', (await createAsana(cfg, { fetch: flaky }).get('/x')).length, 1);
  check('client made two calls for the 429', calls, 2);

  /* C2: a 429 with no (or an empty) Retry-After waits 5 s; a number waits that long */
  for (const [label, hdr, want] of [['missing', {}, 5000], ['empty', { 'retry-after': '' }, 5000], ['2', { 'retry-after': '2' }, 2000]]) {
    const waits = [];
    let n429 = 0;
    const f429 = async () => (++n429 === 1 ? mkRes({}, 429, hdr) : mkRes({ data: [{ gid: 'z' }], next_page: null }));
    await createAsana(cfg, { fetch: f429, sleep: async ms => { waits.push(ms); } }).get('/x');
    check('C2 a 429 with a ' + label + ' Retry-After waits ' + want + ' ms', waits, [want]);
  }
  /* C2: timeouts, network errors and unreadable answers become plain Errors */
  const failWith = async fetchFn => { try { await createAsana(cfg, { fetch: fetchFn, sleep: async () => {} }).get('/x'); return null; } catch (e) { return e; } };
  const timeoutErr = Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
  const tOut = await failWith(async () => { throw timeoutErr; });
  check('C2 a timeout is a plain Error saying so', [tOut && tOut.name, tOut && tOut.message], ['Error', 'Asana didn\'t answer in time']);
  const offline = await failWith(async () => { throw new TypeError('fetch failed'); });
  check('C2 a network error is a plain Error saying so', [offline && offline.name, offline && offline.message], ['Error', 'Asana couldn\'t be reached']);
  const garbled = await failWith(async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => { throw new SyntaxError('Unexpected token < in JSON'); } }));
  check('C2 a non-JSON answer is a plain Error with .status', [garbled && garbled.name, garbled && garbled.message, garbled && garbled.status],
    ['Error', 'Asana sent an answer the helper can\'t read', 200]);
  check('C2 none of them print the token', [tOut, offline, garbled].some(e => e && /tok-secret/.test(e.message)), false);

  let refused = null;
  try { await createAsana(cfg, { fetch: async () => mkRes({ errors: [{ message: 'Not Authorized' }] }, 401) }).get('/x'); } catch (e) { refused = e; }
  check('client: a refused token is a plain message with .status', [refused && refused.status, refused && refused.message], [401, 'Asana refused the token']);
  check('client never prints the token', JSON.stringify(refused.message).includes('tok-secret'), false);
  let gone = null;
  try { await createAsana(cfg, { fetch: async () => mkRes({}, 404) }).get('/x'); } catch (e) { gone = e; }
  check('client: other failures carry .status', gone && gone.status, 404);
  let noTok = '';
  try { await createAsana({}, { fetch: async () => mkRes({}) }).get('/x'); } catch (e) { noTok = e.message; }
  check('client without a token says so', noTok, 'No Asana token yet: add asanaToken to the helper\'s config.');
  check('whoami returns the name', (await createAsana(cfg, { fetch: fixtureFetch() }).whoami()).name, 'Matt Example');

  /* ---------- recording writes only kept data ---------- */
  const rec = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-rec-'));
  const file = recordKept('listings-nyc', [t], { dir: rec, date: '2026-10-20' });
  const saved = fs.readFileSync(file, 'utf8');
  check('record lands in the dated folder', path.relative(rec, file).replace(/\\/g, '/'), 'asana-2026-10-20/listings-nyc.json');
  check('record holds no forbidden text', ['secret', 'Pat Madeup', 'GCI'].some(w => saved.indexOf(w) !== -1), false);

  /* ---------- the dry run, against the made-up Asana ---------- */
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-dry-'));
  const log = [];
  const cfgDry = Object.assign({ asanaToken: 'tok-dry-secret' }, require('../helper/config.js').loadConfig());
  const dr = await dryRun({ cfg: cfgDry, fetch: fixtureFetch(log), outDir: out, date: '2026-10-20', recordDir: rec, record: true });
  check('dry run ok', dr.ok, true);
  const md = fs.readFileSync(dr.reportFile, 'utf8');
  check('dry run report lands in the out folder', path.basename(dr.reportFile), 'asana-dry-run-2026-10-20.md');
  check('report names Listing Status values', ['Active', 'TOTM', 'Graveyard', 'In Contract'].every(w => md.includes(w)), true);
  check('report names sections', ['Fully Executed/Board Package', 'TJ New Dev'].every(w => md.includes(w)), true);
  check('report counts tasks per project', md.includes('13 tasks'), true);
  check('report lists missing kept fields', /missing kept fields:/i.test(md), true);
  check('report carries no addresses, people or secrets', ['Sample Ave', 'Pat Madeup', 'SECRET', 'Agent A', 'tok-dry-secret'].some(w => md.includes(w)), false);
  check('dry run only ever asked with GET', log.every(l => !l.init.method || l.init.method === 'GET'), true);
  check('dry run never asked for notes', log.every(l => !/notes|html_text|attachments/.test(decodeURIComponent(l.url))), true);
  check('dry run recorded the kept tasks', fs.existsSync(path.join(rec, 'asana-2026-10-20', 'listings-NYC.json')), true);
  const recText = fs.readFileSync(path.join(rec, 'asana-2026-10-20', 'listings-NYC.json'), 'utf8');
  check('the recording holds no forbidden text', ['SECRET', 'Pat Madeup', 'GCI', 'Contract Price', '2175000'].some(w => recText.indexOf(w) !== -1), false);

  const noTokenRun = await dryRun({ cfg: {}, fetch: fixtureFetch(), outDir: out });
  check('dry run without a token says so and writes nothing', [noTokenRun.ok, noTokenRun.aborted], [false, 'No Asana token yet: add asanaToken to the helper\'s config.']);

  failures.forEach(f => console.log('FAIL ' + f));
  console.log(pass + ' passed, ' + failures.length + ' failed');
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.log('FAIL (threw) ' + (e && e.stack || e)); process.exit(1); });
