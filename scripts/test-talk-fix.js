/* who has a listing's task, and comments on it: the rules the page, the database and the desktop app share (assets/js/talk-fix.js).  node scripts/test-talk-fix.js */
'use strict';
const T = require('../assets/js/talk-fix.js');
let pass = 0; const bad = [];
const check = (n, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else bad.push(n + '\n      got  ' + a + '\n      want ' + b); };
const NOW = Date.parse('2027-01-04T15:00:00Z'), ago = m => new Date(NOW - m * 60000).toISOString();
const row = (o, a) => Object.assign({ id: 'p1', market: 'NJ', stage: 'Live', asana_gid: '900', core: {}, asana: Object.assign({ gid: '900', name: '7 Made Up Rd', section: 'Active', assignee: 'Olly Ops', assigneeGid: '11', fields: {} }, a) }, o);
const ROSTER = [{ id: 'olly-ops', name: 'Olly Ops' }, { id: 'ann-agent', name: 'Ann Agent' }], INI = { AA: 'ann-agent', OO: 'olly-ops' };
const USERS = [{ gid: '11', name: 'Olly Ops', short: null, seen_at: ago(60) }, { gid: '12', name: 'Ann Agent', short: null, seen_at: ago(60) }, { gid: '13', name: 'Sam Same', short: 'sam', seen_at: ago(60) }, { gid: '14', name: 'Sam Same', short: 'ssame', seen_at: ago(60) },
  { gid: '15', name: 'Old Gone', short: null, seen_at: ago(60 * 24 * 5) }], P = T.people(USERS);
const ask = (o, v) => Object.assign({ field: 'assign', task_gid: '900', status: 'waiting', asked_at: ago(1), value: Object.assign({ from: '11', to: '12' }, v) }, o);

check('fits: an ordinary listing, a pitch, our own purchase', [T.fits(row()), T.fits(row({ stage: 'Pitch' })), T.fits(row({ side: 'buy' }))], [true, true, true]);
check('fits: not these', [row({ stage: 'Archived' }), row({ stage: null }), row({ market: null }), row({ asana_gid: null }), row({ asana_gid: '901' }), row({ asana: null }), row({}, { gone: '2027-01-01' }), row({}, { completed: true }), row({}, { name: '7 Made Up Rd [DUPLICATE]' }), row({}, { section: 'TJ New Dev' }), row({ dev_project_id: 'd', stage: 'Prep' }, { section: null }), null].map(T.fits), Array(12).fill(false));
check('fits: a house of a development once it is listed', T.fits(row({ dev_project_id: 'd' }, { section: null })), true);
const step = o => Object.assign({ gid: '55', name: 'Sign', done: false, who: null, whoGid: null }, o);
check('steps', [step(), step({ done: true }), step({ fixed: 'approval' }), step({ gid: undefined }), (s => { delete s.whoGid; return s; })(step())].map(s => T.stepFits(row(), s)), [true, false, false, false, false]);

check('people: by name, two the same told apart, one not seen for days left out', P.map(p => p.label), ['Ann Agent', 'Olly Ops', 'Sam Same (sam)', 'Sam Same (ssame)']);
check('people: a PC that was off empties nothing', T.people(USERS.map(u => Object.assign({}, u, { seen_at: ago(60 * 24 * 30) }))).length, 5);
check('people: none', T.people(null), []);

check('who: our copy', T.whoHas(row(), null, [], NOW, P), { known: true, gid: '11', name: 'Olly Ops' });
check('who: nobody', T.hasIt(T.whoHas(row({}, { assignee: null, assigneeGid: null }), null, [], NOW, P)), 'Nobody has this in Asana.');
check('who: never read', (() => { const r = row(); delete r.asana.assigneeGid; const w = T.whoHas(r, null, [], NOW, P); return [w.known, T.hasIt(w)]; })(), [false, '']);
check('who: one that landed is laid over it', T.hasIt(T.whoHas(row(), null, [ask({ status: 'done', done_at: ago(1) })], NOW, P)), 'Ann Agent has this in Asana.');
check('who: taken off', T.whoHas(row(), null, [ask({ status: 'done', done_at: ago(1) }, { to: null })], NOW, P), { known: true, gid: null, name: null });
check('who: a teammate has changed it since', T.whoHas(row({}, { assignee: 'Sam Same', assigneeGid: '13' }), null, [ask({ status: 'done', done_at: ago(1) })], NOW, P).gid, '13');
check('who: ten minutes on, our copy; waiting or failed, our copy', [ask({ status: 'done', done_at: ago(11) }), ask(), ask({ status: 'failed' })].map(w => T.whoHas(row(), null, [w], NOW, P).gid), ['11', '11', '11']);
{ const no = (v, m) => ask({ status: 'failed', error: T.SAY.newer, done_at: ago(m || 1), seen: { v } });
  check('who: refused, as somebody else has it: that person, or nobody, or somebody unknown here', [no('13'), no(null), no('99')].map(w => T.hasIt(T.whoHas(row(), null, [w], NOW, P))), ['Sam Same (sam) has this in Asana.', 'Nobody has this in Asana.', 'Somebody has this in Asana.']);
  check('who: ...for ten minutes, never over a newer read, and another try starts from them', [T.whoHas(row(), null, [no('13', 11)], NOW, P).gid, T.whoHas(row({}, { assignee: 'Ann Agent', assigneeGid: '12' }), null, [no('13')], NOW, P).gid, T.whoHas(row(), null, [ask({ status: 'done', asked_at: ago(1), done_at: ago(1) }, { from: '13', to: '12' }), Object.assign(no('13', 3), { asked_at: ago(4) })], NOW, P).gid], ['11', '12', '12']);
  check('who: ...and it still says why', T.assignLines([no('13')], row(), P, NOW).map(l => l.kind), ['failed']); }
check('who: a step by its own id', [T.whoHas(row(), step({ who: 'Ann Agent', whoGid: '12' }), [], NOW, P).name, T.whoHas(row(), step(), [ask({ task_gid: '55', status: 'done', done_at: ago(1) }, { from: null })], NOW, P).gid, T.whoHas(row(), step(), [ask({ status: 'done', done_at: ago(1) }, { from: null })], NOW, P).gid], ['Ann Agent', '12', null]);

const says = o => T.assignSays(Object.assign({ row: row(), step: null, who: T.whoHas(row(), null, [], NOW, P), initials: INI, roster: ROSTER }, o)).map(s => s.text);
const ann = T.pick(P, '12'), sam = T.pick(P, '13');
check('says: nothing picked, or the same', [says({ to: undefined }), says({ to: T.pick(P, '11') })], [[], []]);
check('says: to somebody', says({ to: ann }), ['Ann Agent may be told by Asana, and will follow this listing there.', 'Asana takes Olly Ops off it. Anyone following it still does.', 'Asana shows this as Matt\'s doing.', 'No agent is confirmed here, so the workspace will suggest Ann Agent as its agent.']);
check('says: to nobody', says({ to: null }), ['Asana takes Olly Ops off it. Anyone following it still does.', 'Asana shows this as Matt\'s doing.', 'The workspace will no longer suggest Olly Ops as its agent.']);
check('says: for Matt', says({ to: null, owner: true }).length, 2);
check('says: from nobody', says({ who: { known: true, gid: null, name: null }, to: sam }), ['Sam Same may be told by Asana, and will follow this listing there.', 'Asana shows this as Matt\'s doing.']);
check('says: a step has no agent', says({ step: step(), to: ann }).slice(0, 1).concat(says({ step: step(), to: ann }).length), ['Ann Agent may be told by Asana, and will follow this step there.', 3]);
const agent = r => T.agentSays({ row: r, from: 'Olly Ops', to: 'Ann Agent', initials: INI, roster: ROSTER });
check('agent: confirmed here, a Point Person, or kept: nothing changes', [row({ core: { agentIds: ['olly-ops'] } }), row({}, { fields: { '🧑‍💼 Point Person': 'OO' } }), row({}, { kept: { agents: ['olly-ops'] } })].map(agent), ['', '', '']);

check('comment: what is said', [T.commentSays({ owner: false, text: 'hi' }).map(s => s.id), T.commentSays({ owner: true, text: '@Ann hi' }).map(s => s.id)], [['matt', 'tell'], ['tell', 'tag']]);
check('text: trimmed, one kind of line end', T.read(' \u00a0\r\nOne\r\ntwo\rthree \t\n').text, 'One\ntwo\nthree');
check('text: blank', ['', '  \n\t ', null, '\u200b'].map(t => T.read(t).no), Array(4).fill('Write the comment first.'));
check('text: 1,000 letters, an emoji one', [T.read('🏠'.repeat(1000)).text.length, T.read('🏠'.repeat(1001)).no], [2000, 'Keep it to 1,000 characters. This is 1,001.']);
const A = 'https://app.asana.com';
check('links: a task or a project', ['/0/123/456', '/0/123/456/f', '/1/12/project/34', '/1/12/project/34/task/56?focus=true', '/1/12/task/56.', '/0/123/456/'].map(u => !!T.read('see ' + A + u + ' ok').text), Array(6).fill(true));
check('links: anything else', ['/0/profile/123', '/1/12/profile/34', '/0/%70rofile/1', '', '/0/123', '/0/123/456/profile/7', ':443/0/1/2'].map(u => !!T.read('see ' + A + u).no), Array(7).fill(true));
check('links: one bad among good, any case, in brackets', [T.read(A + '/0/1/2 ' + A + '/0/profile/3').no, T.read('HTTPS://APP.ASANA.COM/0/PROFILE/3').no].map(Boolean).concat(!!T.read('(' + A + '/0/1/2)').text), [true, true, true]);
check('links: elsewhere', T.read('https://www.elliman.com/x').text, 'https://www.elliman.com/x');
check('sent', [T.sent('Olly Ops', false, 'Hi'), T.sent('Matt', true, 'Hi')], ['Olly Ops (from the workspace): Hi', 'Hi']);

const al = (w, copy) => { const l = T.assignLines([w], row({}, { assigneeGid: copy || '11', checklist: [{ block: 'prep', steps: [step()] }] }), P, NOW)[0]; return l ? [l.kind, l.text] : null; };
check('assign: on its way', al(ask()), ['waiting', 'Giving this to Ann Agent in Asana. This takes about a minute.']);
check('assign: off, on its way', al(ask({}, { to: null }))[1], 'Taking everybody off this in Asana. This takes about a minute.');
check('assign: done, then read back', [al(ask({ status: 'done', done_at: ago(1) }), '11'), al(ask({ status: 'done', done_at: ago(1) }), '12')], [['done', 'Ann Agent has this in Asana now.'], null]);
check('assign: never sent', al(ask({ asked_at: ago(20) })), ['old', 'The change was not sent. Matt\'s computer may have been off. Try it again.']);
check('assign: unclear', [al(ask({ status: 'working', asked_at: ago(20) })), al(ask({ status: 'failed', error: T.SAY.maybe }))].map(l => l[0]), ['unsure', 'unsure']);
check('assign: refused', al(ask({ status: 'failed', error: T.SAY.newer })), ['failed', 'The change was not sent: somebody else has it in Asana now.']);
check('assign: a day old, or another task\'s', [al(ask({ status: 'failed', asked_at: ago(1500) })), al(ask({ task_gid: '56' }))], [null, null]);
check('assign: a step is named', [al(ask({ task_gid: '55' }, { from: null }))[1], al(ask({ task_gid: '55', status: 'done', done_at: ago(1) }, { from: null }))[1]], ['Giving “Sign” to Ann Agent in Asana. This takes about a minute.', 'Ann Agent has “Sign” in Asana now.']);
check('assign: failed, and Asana says it already', al(ask({ status: 'failed', error: T.SAY.maybe }), '12'), null);
const cl = o => { const l = T.commentLines([Object.assign({ field: 'comment', status: 'waiting', asked_at: ago(1), value: { print: 'x' } }, o)], NOW)[0]; return l ? [l.kind, l.text] : null; };
check('comment: each state', [cl(), cl({ status: 'done', done_at: ago(60) }), cl({ asked_at: ago(20) }), cl({ status: 'failed', error: T.SAY.unsure }), cl({ status: 'failed', error: T.SAY.cap })], [['waiting', 'Sending your comment to Asana. This takes about a minute.'], ['done', 'Your comment is in Asana.'],
  ['old', 'Your comment was not sent. Matt\'s computer may have been off. Send it again.'], ['unsure', 'Asana may or may not have your comment. Check there before you write it again.'], ['failed', 'Your comment was not sent: that is all of these for today. Do it in Asana.']]);
{ // one that failed is never hidden by a later one that landed
  const R = row({}, { checklist: [{ block: 'prep', steps: [step()] }] }), L = rows => T.assignLines(rows, R, P, NOW).map(l => l.kind + ': ' + l.text), C = rows => T.commentLines(rows, NOW).map(l => l.kind + ': ' + l.text);
  const c = (status, m, print, o) => Object.assign({ id: 'c' + m, field: 'comment', status, asked_at: ago(m), done_at: ago(m), value: { print } }, o);
  check('assign: the listing\'s failed, a step\'s landed: both said', L([ask({ task_gid: '55', status: 'done', asked_at: ago(1), done_at: ago(1) }, { from: null }), ask({ status: 'failed', error: T.SAY.newer, asked_at: ago(3) })]), ['done: Ann Agent has “Sign” in Asana now.', 'failed: The change was not sent: somebody else has it in Asana now.']);
  check('assign: refused for a step that has gone since: said, by the name it had; on another task of the listing\'s, or landed: nothing', [L([ask({ task_gid: '77', asana_field: 'Old step', status: 'failed', error: T.SAY.step }, { from: null })]), L([ask({ task_gid: '77', asana_field: 'Assignee', status: 'failed', error: T.SAY.step })]), L([ask({ task_gid: '77', asana_field: 'Old step', status: 'done', done_at: ago(1) })])],
    [['failed: The change to “Old step” was not sent: ' + T.SAY.step + '.'], [], []]);
  check('assign: tried again and landed: only that', L([ask({ status: 'done', asked_at: ago(1), done_at: ago(1) }), ask({ status: 'failed', error: T.SAY.wrong, asked_at: ago(3) })]), ['done: Ann Agent has this in Asana now.']);
  check('assign: a step\'s refusal names it', L([ask({ task_gid: '55', status: 'failed', error: T.SAY.newer }, { from: null })]), ['failed: The change to “Sign” was not sent: somebody else has it in Asana now.']);
  check('comment: an earlier one failed, a later one landed: both said', C([c('failed', 3, 'a', { error: T.SAY.wrong }), c('done', 1, 'b')]), ['done: Your comment is in Asana.', 'failed: An earlier comment was not sent: ' + T.SAY.wrong + '.']);
  check('comment: the same words sent again and landed: only that', C([c('failed', 3, 'a', { error: T.SAY.wrong }), c('done', 1, 'a')]), ['done: Your comment is in Asana.']);
  check('comment: two that landed: said once; two on their way: both', [C([c('done', 3, 'a'), c('done', 1, 'b')]).length, C([c('waiting', 3, 'a'), c('waiting', 1, 'b')]).length], [1, 2]);
  const two = [ask({ status: 'done', asked_at: ago(3), done_at: ago(3) }), ask({ status: 'done', asked_at: ago(1), done_at: ago(1) }, { from: '12', to: '13' })], at = g => T.whoHas(row({}, { assigneeGid: g }), null, two, NOW, P).gid;
  check('two changes before Asana is read back: the last one, whichever our copy has', [at('11'), at('12'), at('13'), at('14')], ['13', '13', '13', '14']);
  check('and the line says so', L(two), [(P.find(x => x.gid === '13') || {}).name + ' has this in Asana now.'].map(x => 'done: ' + x));
  check('given and given back', T.whoHas(row(), null, [ask({ status: 'done', asked_at: ago(3), done_at: ago(3) }), ask({ status: 'done', asked_at: ago(1), done_at: ago(1) }, { from: '12', to: '11' })], NOW, P).gid, '11');
}
check('comment: a day on', cl({ status: 'done', done_at: ago(1500), asked_at: ago(1501) }), null);
check('the database\'s refusals in words', Object.keys(T.SAID).map(k => T.said({ message: k, status: 400 }) === T.SAID[k]), Object.keys(T.SAID).map(() => true));
check('never DE, helper or a code', /\bDE\b|helper|\bM\d+\b/.test(Object.values(T.SAY).concat(Object.values(T.SAID)).join(' ')), false);

console.log(pass + ' passed, ' + bad.length + ' failed'); bad.forEach(b => console.log('  FAIL ' + b)); process.exit(bad.length ? 1 : 0);
