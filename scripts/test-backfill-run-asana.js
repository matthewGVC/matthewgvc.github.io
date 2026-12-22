/* the backfill's Asana writes (helper/asana-backfill.js), on a fake Asana `call` only:
   made-up tasks and names, nothing reaches Asana */
'use strict';
const AB = require('../helper/asana-backfill.js');

let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : (fail++, console.log('FAIL ' + name + '\n  expected ' + JSON.stringify(want) + '\n  got      ' + JSON.stringify(got)));
}

/* a fake Asana: tasks { gid: { name, custom_fields } }, projects { gid: { html_notes } } */
function fakeAsana(tasks, projects) {
  const calls = [];
  const opt = (gid, ids) => ({ gid, enum_options: ids });
  const call = async (method, p, body) => {
    calls.push({ method, path: p.split('?')[0], body: body || null });
    let m = /^\/tasks\/([^/?]+)(\/stories)?/.exec(p);
    if (m) {
      const t = tasks[decodeURIComponent(m[1])];
      if (!t) throw new Error('The Asana task is gone');
      if (method === 'GET') return JSON.parse(JSON.stringify(Object.assign({ gid: m[1] }, t)));
      if (method === 'POST' && m[2]) { (t.stories = t.stories || []).push(body.data.text); return {}; }
      if (method === 'PUT') {
        if (body.data.name !== undefined) t.name = body.data.name;
        Object.keys(body.data.custom_fields || {}).forEach(fg => {
          const f = t.custom_fields.find(x => x.gid === fg), v = body.data.custom_fields[fg];
          const prev = f.multi_enum_values || [];   // a retired option is on the task but not among enum_options
          const nameOf = g => (f.enum_options.find(o => o.gid === g) || prev.find(x => x.gid === g) || {}).name;
          if (f.resource_subtype === 'multi_enum') { f.multi_enum_values = (v || []).map(g => ({ gid: g, name: nameOf(g) })); f.display_value = f.multi_enum_values.map(x => x.name).join(', ') || null; }
          else if (f.resource_subtype === 'enum') { f.enum_value = v ? { name: nameOf(v) } : null; f.display_value = v ? nameOf(v) : null; }
          else f.display_value = v;
        });
        return {};
      }
    }
    m = /^\/projects\/([^/?]+)/.exec(p);
    if (m) {
      const pr = projects[decodeURIComponent(m[1])];
      if (method === 'GET') return { html_notes: pr.html_notes };
      if (method === 'PUT') { pr.html_notes = body.data.html_notes; return {}; }
    }
    throw new Error('unexpected ' + method + ' ' + p);
  };
  void opt;
  return { call, calls, tasks, projects };
}
const PT_OPTS = [{ gid: 'o1', name: 'Condo', enabled: true }, { gid: 'o2', name: 'Residential', enabled: true }, { gid: 'o3', name: 'Resale', enabled: true }, { gid: 'o4', name: 'Old', enabled: false }];
const PT = (vals) => ({ gid: 'fpt', name: 'ℹ️  Property Type', resource_subtype: 'multi_enum', enum_options: PT_OPTS,
  multi_enum_values: vals.map(n => ({ gid: (PT_OPTS.find(o => o.name === n) || { gid: 'retired-' + n }).gid, name: n })), display_value: vals.join(', ') || null });
const names = f => (f.multi_enum_values || []).map(x => ({ name: x.name }));
const text = (gid, name, v) => ({ gid, name, resource_subtype: 'text', display_value: v == null ? null : v });
const taskOf = (name, extra) => ({ name, custom_fields: [text('fh', '📍 City/Hood', null), text('fz', '📍 Zip Code', null), text('fc', '📍 County', 'Testcounty'), PT(['Residential', 'Resale'])].concat(extra || []) });

(async () => {
  /* the Property Type options the CLI reads */
  {
    const A = fakeAsana({ t1: taskOf('1 Sample Rd') }, {});
    check('the CLI reads Property Type options (enabled only)', await AB.readPropertyTypeOptions(A.call, 't1'), ['Condo', 'Residential', 'Resale']);
    check('the options are read with a GET only', A.calls.map(c => c.method), ['GET']);
  }

  /* asana-name */
  {
    const A = fakeAsana({ t1: taskOf('1 sample road'), t2: taskOf('Someone renamed it') }, {});
    const r = await AB.applyAsana({ op: 'asana-name', gid: 't1', from: '1 sample road', to: '1 Sample Rd', town: 'Testville' }, { call: A.call, story: true });
    check('asana-name renames, fills an empty City/Hood, says so once', [r.done, A.tasks.t1.name, A.tasks.t1.custom_fields[0].display_value, A.tasks.t1.stories],
      [true, '1 Sample Rd', 'Testville', ['Renamed to "1 Sample Rd" to match the GVC naming rule; Testville moved to City/Hood.']]);
    check('asana-name keeps what undo needs', [r.before, r.after], [{ gid: 't1', name: '1 sample road', cityHood: null }, { name: '1 Sample Rd', cityHood: 'Testville' }]);
    const s = await AB.applyAsana({ op: 'asana-name', gid: 't2', from: '2 sample road', to: '2 Sample Rd', town: null }, { call: A.call });
    check('asana-name fails when the live name changed', [s.done, s.failed, s.why, A.tasks.t2.name, A.calls.filter(c => c.method !== 'GET' && /t2/.test(c.path)).length],
      [false, true, 'The name changed in Asana since the plan; run plan again', 'Someone renamed it', 0]);
    await AB.undoAsana({ op: 'asana-name', gid: 't1' }, r.before, { call: A.call, after: r.after });
    check('undoAsana clears a City/Hood the rename filled', [A.tasks.t1.name, A.tasks.t1.custom_fields[0].display_value], ['1 sample road', null]);
    const last = A.calls[A.calls.length - 1];
    check('the cleared City/Hood goes as null', last.body, { data: { name: '1 sample road', custom_fields: { fh: null } } });
    // a rename that found City/Hood filled leaves it on undo
    const B = fakeAsana({ t3: taskOf('3 sample road') }, {});
    B.tasks.t3.custom_fields[0].display_value = 'Elsewhere';
    const r3 = await AB.applyAsana({ op: 'asana-name', gid: 't3', from: '3 sample road', to: '3 Sample Rd', town: 'Testville' }, { call: B.call });
    await AB.undoAsana({ op: 'asana-name', gid: 't3' }, r3.before, { call: B.call, after: r3.after });
    check('undo leaves a City/Hood the rename did not fill', [B.tasks.t3.name, B.tasks.t3.custom_fields[0].display_value], ['3 sample road', 'Elsewhere']);
    // changed since the run
    const C = fakeAsana({ t4: taskOf('4 sample road') }, {});
    const r4 = await AB.applyAsana({ op: 'asana-name', gid: 't4', from: '4 sample road', to: '4 Sample Rd' }, { call: C.call });
    C.tasks.t4.name = 'Hand made';
    let e4 = null; try { await AB.undoAsana({ op: 'asana-name', gid: 't4' }, r4.before, { call: C.call, after: r4.after }); } catch (e) { e4 = e.message; }
    check('undo refuses a name changed since the run', [e4, C.tasks.t4.name], ['Changed since the run', 'Hand made']);
  }

  /* asana-field */
  {
    const A = fakeAsana({ t1: taskOf('1 Sample Rd'), t2: { name: 'x', custom_fields: [] } }, {});
    const z = await AB.applyAsana({ op: 'asana-field', gid: 't1', field: '📍 Zip', value: '00001' }, { call: A.call, story: true });
    check('asana-field finds 📍 Zip Code as 📍 Zip and writes the empty field', [z.done, A.tasks.t1.custom_fields[1].display_value, z.before, z.after],
      [true, '00001', { gid: 't1', field: '📍 Zip', value: null }, { value: '00001' }]);
    check('asana-field tells the task once, by itself', A.tasks.t1.stories, ['Filled Zip (00001) for the GVC review.']);
    const c = await AB.applyAsana({ op: 'asana-field', gid: 't1', field: '📍 County', value: 'Othercounty' }, { call: A.call, story: false });
    check('asana-field writes only an empty field', [c.done, c.why, A.tasks.t1.custom_fields[2].display_value], [false, 'County is already filled', 'Testcounty']);
    const n = await AB.applyAsana({ op: 'asana-field', gid: 't2', field: '📍 County', value: 'X' }, { call: A.call });
    check('a field the task lacks is skipped, plainly', [n.done, n.why], [false, 'The task has no County field']);
    const t = await AB.applyAsana({ op: 'asana-field', gid: 't1', field: 'ℹ️ Property Type', value: 'Condo' }, { call: A.call, story: false });
    const put = A.calls.filter(c => c.method === 'PUT').pop();
    check('Property Type gains the type and keeps its other tags', [t.done, put.body, names(A.tasks.t1.custom_fields[3])], [true, { data: { custom_fields: { fpt: ['o2', 'o3', 'o1'] } } }, [{ name: 'Residential' }, { name: 'Resale' }, { name: 'Condo' }]]);
    check('Property Type keeps its old option names', [t.before, t.after], [{ gid: 't1', field: 'ℹ️ Property Type', value: ['Residential', 'Resale'] }, { value: ['Residential', 'Resale', 'Condo'] }]);
    check('story false sends no story', A.tasks.t1.stories.length, 1);
    const again = await AB.applyAsana({ op: 'asana-field', gid: 't1', field: 'ℹ️ Property Type', value: 'Condo' }, { call: A.call, story: false });
    check('Property Type already has the type: skipped', [again.done, again.why], [false, 'Already Condo']);
    await AB.undoAsana({ op: 'asana-field', gid: 't1', field: 'ℹ️ Property Type' }, t.before, { call: A.call, after: t.after });
    check('undoAsana restores a multi_enum\'s old values', names(A.tasks.t1.custom_fields[3]), [{ name: 'Residential' }, { name: 'Resale' }]);
    await AB.undoAsana({ op: 'asana-field', gid: 't1', field: '📍 Zip' }, z.before, { call: A.call, after: z.after });
    check('undoAsana clears a filled field with null', [A.tasks.t1.custom_fields[1].display_value, A.calls.filter(c => c.method === 'PUT').pop().body], [null, { data: { custom_fields: { fz: null } } }]);
    // an empty Property Type goes back as null
    const B = fakeAsana({ t5: { name: 'y', custom_fields: [PT([])] } }, {});
    const t5 = await AB.applyAsana({ op: 'asana-field', gid: 't5', field: 'ℹ️ Property Type', value: 'Condo' }, { call: B.call, story: false });
    await AB.undoAsana({ op: 'asana-field', gid: 't5', field: 'ℹ️ Property Type' }, t5.before, { call: B.call, after: t5.after });
    check('an empty Property Type goes back as null', [B.calls.filter(c => c.method === 'PUT').pop().body, names(B.tasks.t5.custom_fields[0])], [{ data: { custom_fields: { fpt: null } } }, []]);
    // a retired tag (Apartment, no longer a choice in Asana) stays on the task: written by its own gid (12-02 run, 336 W23 - 2)
    const C = fakeAsana({ t6: { name: 'z', custom_fields: [PT(['Residential', 'Apartment'])] } }, {});
    const t6 = await AB.applyAsana({ op: 'asana-field', gid: 't6', field: 'ℹ️ Property Type', value: 'Condo' }, { call: C.call, story: false });
    check('a retired tag is kept by its gid', [t6.done, C.calls.filter(c => c.method === 'PUT').pop().body, names(C.tasks.t6.custom_fields[0])],
      [true, { data: { custom_fields: { fpt: ['o2', 'retired-Apartment', 'o1'] } } }, [{ name: 'Residential' }, { name: 'Apartment' }, { name: 'Condo' }]]);
    await AB.undoAsana({ op: 'asana-field', gid: 't6', field: 'ℹ️ Property Type' }, t6.before, { call: C.call, after: t6.after });
    check('undo puts a retired tag back by its gid', [C.calls.filter(c => c.method === 'PUT').pop().body, names(C.tasks.t6.custom_fields[0])],
      [{ data: { custom_fields: { fpt: ['o2', 'retired-Apartment'] } } }, [{ name: 'Residential' }, { name: 'Apartment' }]]);
    await AB.fieldStory(B.call, 't5', ['Zip (00001)', 'County (Testcounty)']);
    check('fieldStory: one story listing the fields', B.tasks.t5.stories, ['Filled Zip (00001) for the GVC review. Filled County (Testcounty) for the GVC review.']);
  }

  /* asana-project-address */
  {
    const A = fakeAsana({}, { pj: { html_notes: '<body>Five homes by the sea.\nSecond line</body>' } });
    const op = { op: 'asana-project-address', projectGid: 'pj', address: '10 Sample Way & Co' };
    const r = await AB.applyAsana(op, { call: A.call });
    check('the project address is prepended', [r.done, A.projects.pj.html_notes], [true, '<body>10 Sample Way &amp; Co\nFive homes by the sea.\nSecond line</body>']);
    const r2 = await AB.applyAsana(op, { call: A.call });
    check('a second run does not prepend again', [r2.done, A.projects.pj.html_notes.split('10 Sample Way').length], [false, 2]);
    A.projects.pj.html_notes = A.projects.pj.html_notes.replace('Second line', 'Second line, tidied by Asana');
    await AB.undoAsana(op, r.before, { call: A.call, after: r.after });
    check('undoAsana puts the old description back (first line compared only)', A.projects.pj.html_notes, '<body>Five homes by the sea.\nSecond line</body>');
    const E = fakeAsana({}, { pe: { html_notes: '' } });
    const re = await AB.applyAsana({ op: 'asana-project-address', projectGid: 'pe', address: '11 Sample Way' }, { call: E.call });
    await AB.undoAsana({ op: 'asana-project-address', projectGid: 'pe' }, re.before, { call: E.call, after: re.after });
    check('an empty description: added, then put back empty', [re.after.html_notes, E.projects.pe.html_notes], ['<body>11 Sample Way\n</body>', '<body></body>']);
  }

  /* only the four fields, ever; the rename comment can be held back */
  {
    const A = fakeAsana({ t1: taskOf('1 Sample Rd', [{ gid: 'fp', name: '💵 Current Price', resource_subtype: 'number', display_value: null }]) }, {});
    const refused = async (f, fn) => { try { await fn(); return null; } catch (e) { return e.message; } };
    check('asana-field refuses a field outside City/Hood, County, Zip and Property Type, before asking Asana', [
      await refused('p', () => AB.applyAsana({ op: 'asana-field', gid: 't1', field: '💵 Current Price', value: '1' }, { call: A.call })),
      await refused('u', () => AB.undoAsana({ op: 'asana-field', gid: 't1', field: 'Listing Status' }, { value: null }, { call: A.call, after: { value: 'x' } })), A.calls.length],
      ["The backfill doesn't write Asana's 💵 Current Price.", "The backfill doesn't write Asana's Listing Status.", 0]);
    const z = await AB.applyAsana({ op: 'asana-field', gid: 't1', field: '📍 Zip Code', value: '00002' }, { call: A.call, story: false });
    check('the allow-list goes through the aliases (📍 Zip Code is 📍 Zip)', z.done, true);
    const r = await AB.applyAsana({ op: 'asana-name', gid: 't1', from: '1 Sample Rd', to: '1 Sample Road' }, { call: A.call, story: false });
    check('story false: the rename sends no comment', [r.done, A.tasks.t1.stories || []], [true, []]);
    // a comment emails every follower, so a call that doesn't ask for one sends none
    const Q = fakeAsana({ t1: taskOf('5 sample road') }, {});
    const q1 = await AB.applyAsana({ op: 'asana-name', gid: 't1', from: '5 sample road', to: '5 Sample Rd', town: 'Testville' }, { call: Q.call });
    const q2 = await AB.applyAsana({ op: 'asana-field', gid: 't1', field: '📍 Zip', value: '00005' }, { call: Q.call });
    check('no story option: neither the rename nor the field fill sends a comment', [q1.done, q2.done, Q.tasks.t1.stories || []], [true, true, []]);
  }

  /* the zip fill's needs (R10): a check on the task just read, before anything is sent; and a zip compared as five digits */
  {
    const opts = [], live = Object.assign(taskOf('6 Sample Rd'), { completed: false, memberships: [{ project: { gid: 'P1' }, section: { name: '🟢  Active' } }] });
    const A = fakeAsana({ t1: live }, {}), call = async (m, p, b) => { if (m === 'GET') opts.push(decodeURIComponent(p)); return A.call(m, p, b); };
    const op = { op: 'asana-field', gid: 't1', field: '📍 Zip', value: '07701' }, seen = [];
    const no = await AB.applyAsana(op, { call, check: async (t, f) => { seen.push([t.name, t.completed, t.memberships[0].project.gid, f.name]); return 'It was moved'; } });
    check('a check that says why not: nothing is written, and the reason comes back', [no, A.calls.map(c => c.method)], [{ done: false, why: 'It was moved' }, ['GET']]);
    check('the check is handed the task as just read, and its field', seen, [['6 Sample Rd', false, 'P1', '📍 Zip Code']]);
    check('the read asks for the name, the projects and completion', ['name', 'completed', 'memberships.project.gid'].every(k => opts[0].split('opt_fields=')[1].split(',').indexOf(k) !== -1), true);
    let threw = null; try { await AB.applyAsana(op, { call, check: async () => { throw new Error('stop here'); } }); } catch (e) { threw = e.message; }
    check('a check that throws: nothing is written', [threw, A.calls.some(c => c.method === 'PUT')], ['stop here', false]);
    const yes = await AB.applyAsana(op, { call, check: async () => null });
    check('a check that passes: written, no comment', [yes.done, A.tasks.t1.custom_fields[1].display_value, A.tasks.t1.stories || []], [true, '07701', []]);
    let asked = 0; const full = await AB.applyAsana(op, { call, check: async () => { asked++; return null; } });
    check('a filled zip never reaches the check', [full.done, full.why, asked], [false, 'Zip is already filled', 0]);
    // undo: the same check, and the same read
    const before = { gid: 't1', field: '📍 Zip', value: null }, uop = { op: 'asana-field', gid: 't1', field: '📍 Zip' };
    const un = await AB.undoAsana(uop, before, { call, after: { value: '07701' }, check: async t => 'Moved: ' + t.memberships.length });
    check('undo: a check that says why not', [un, A.tasks.t1.custom_fields[1].display_value], [{ done: false, why: 'Moved: 1' }, '07701']);
    A.tasks.t1.custom_fields[1].display_value = '7701';
    check('undo compares a zip as five digits: 7701 is still 07701', [await AB.undoAsana(uop, before, { call, after: { value: '07701' } }), A.tasks.t1.custom_fields[1].display_value], [{ done: true }, null]);
    for (const [now, ours] of [['07702', '07701'], [null, '07701'], ['near the park', 'by the sea']]) {
      A.tasks.t1.custom_fields[1].display_value = now;
      let e1 = null; try { await AB.undoAsana(uop, before, { call, after: { value: ours } }); } catch (e) { e1 = e.message; }
      check('undo refuses a zip that is not ours any more (' + now + ')', [e1, A.tasks.t1.custom_fields[1].display_value], ['Changed since the run', now]);
    }
    A.tasks.t1.custom_fields[2].display_value = '7701';
    let e2 = null; try { await AB.undoAsana({ op: 'asana-field', gid: 't1', field: '📍 County' }, before, { call, after: { value: '07701' } }); } catch (e) { e2 = e.message; }
    check('any other field is still compared as text', e2, 'Changed since the run');
  }

  check('asanaCaller needs the token', (() => { try { AB.asanaCaller({}); return null; } catch (e) { return e.message; } })(), 'No Asana token yet: add asanaToken to the helper\'s config.');

  console.log(pass + ' passed' + (fail ? ', ' + fail + ' failed' : ''));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAIL (threw) ' + (e && e.stack || e)); process.exit(1); });
