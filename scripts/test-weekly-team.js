/* ============================================================
   The team's weekly emails (helper/weekly/, stage 13): who gets one, what each may say, the slot, and that nothing goes out while it is off.
     node scripts/test-weekly-team.js        no network, a made-up book, a fake mailbox
   ============================================================ */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const P = require('../helper/weekly/person.js'), T = require('../helper/weekly/team.js');
const { due } = require('../helper/schedule.js');
const { teamWeeklyJobs } = require('../helper/runner.js');
let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  if (!ok) console.log('  FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got));
}
const NOW = '2026-12-27T23:00:00Z';   // Sunday, 18:00 in New York
const roster = [['ann-ny', 'Ann York', 'NYC'], ['ned-nj', 'Ned Jersey', 'NJ'], ['flo-fl', 'Flo Rida', 'FL'], ['olga-ops', 'Olga Ops', 'NYC']].map(r => ({ id: r[0], name: r[1], market: r[2] }));
const who = (name, role, markets) => ({ name, role, market: markets ? markets[0] : null, markets: markets || null });
const ANN = who('Ann York', 'team', ['NYC']), NED = who('Ned Jersey', 'team', ['NJ']), OLGA = who('Olga Ops', 'ops', ['NYC']), JIM = who('Jim Ops', 'ops', ['NJ', 'FL']), MIA = who('Mia Market', 'marketing');
const prop = o => Object.assign({ id: 'x', slug: 'x', label: 'x', kind: 'sale', market: 'NYC', stage: 'Live', milestones: {}, match: { list: [] }, version: 1, created_at: '2026-01-05T12:00:00Z' }, o,
  { core: Object.assign({ address: o.label, price: 7654321, sellerName: 'Zelda Seller' }, o.core) });
const rows = o => Object.assign({
  properties: [
    prop({ id: 'n1', slug: '10-a', label: '10 Apple St - 1A', core: { agentIds: ['ann-ny'] }, milestones: { exclusiveExpiresOn: { on: '2026-12-20' } }, match: { list: [{ code: 'M9', key: 'M9', text: 'Exclusive ended.', values: { exclusiveExpiresOn: '2026-12-20' } }] } }),
    prop({ id: 'n2', slug: '20-b', label: '20 Berry St - 2B', stage: 'In contract', core: { agentIds: ['ann-ny'] }, milestones: { ccOn: { on: '2027-01-04' } } }),
    prop({ id: 'n3', slug: '30-c', label: '30 Cedar St - 3C', core: { agentIds: ['someone-else'] }, match: { list: [{ code: 'M3', key: 'M3', text: 'Asana says $1; DE says $2.' }] } }),
    prop({ id: 'n4', slug: '1-test-st-1a', label: '1 Test St - 1A', core: { agentIds: ['ann-ny'] } }),
    prop({ id: 'n5', slug: '50-e', label: '50 Elm St - 5E', side: 'buy', core: { agentIds: ['ann-ny'] } }),
    prop({ id: 'j1', slug: '40-dune', label: '40 Dune Rd', market: 'NJ', core: { agentIds: ['ned-nj'] } })],
  pitches: [], documents: [], requests: [], claims: [], typed: [], feedback: [],
  devProjects: [{ id: 'd1', slug: 'palm-house', label: 'Palm House', market: 'FL', status: 'active', milestones: {}, facts: {}, overview: { open: [{ label: 'LLC bank account', section: 'Purchase', on: '2026-12-29' }, { label: 'Permit issued', section: 'Build', on: '2026-12-10' }] } }],
  changes: [
    { property_id: 'n2', field: 'price', old_value: 7000000, new_value: 7654321, at: '2026-12-24T15:00:00Z', source: 'Asana', note: 'Zelda Seller asked' },
    { property_id: 'n3', field: 'price', old_value: 1, new_value: 2, at: '2026-12-24T15:00:00Z', source: 'Asana' }],
  events: [
    { event_key: 'e1', kind: 'listing_showing', starts_at: '2026-12-23T18:00:00Z', ends_at: '2026-12-23T18:30:00Z', cancelled: false, market: 'NYC', property_id: 'n1', agent_ids: ['ann-ny'], notes_feedback: [] },
    { event_key: 'e2', kind: 'open_house', starts_at: '2027-01-03T17:00:00Z', ends_at: '2027-01-03T18:30:00Z', cancelled: false, market: 'NYC', property_id: 'n1', agent_ids: ['ann-ny'], notes_feedback: [] },
    { event_key: 'e3', kind: 'open_house', starts_at: '2027-01-02T17:00:00Z', cancelled: true, market: 'NYC', property_id: 'n1', agent_ids: ['ann-ny'] },
    { event_key: 'e4', kind: 'buyer_showing', starts_at: '2027-01-02T17:00:00Z', cancelled: false, market: 'NYC', property_id: null, agent_ids: ['someone-else'] }] }, o);
const make = (w, o) => P.build(rows(o), w, { now: NOW, roster });
const sec = (m, k) => (m.sections.filter(s => s.key === k)[0] || { rows: [] });
const names = (m, k) => sec(m, k).rows.map(r => r.name);
const home = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-weekly-'));
const put = (h, n, x) => fs.writeFileSync(path.join(h, n), typeof x === 'string' ? x : JSON.stringify(x));

(async () => {
  /* ---------- an agent ---------- */
  const ann = await make(ANN);
  check('an agent: what is late, then the showing that waits for feedback', sec(ann, 'need').rows.map(r => [r.name, r.text]), [['10 Apple St - 1A', 'Exclusive ended 20 Dec'], ['10 Apple St - 1A', '1 showing needs feedback']]);
  check('an agent: their dates and their own open house, in order, in New York time; a cancelled one and another agent\'s are not there',
    sec(ann, 'soon').rows.map(r => [r.name, r.text, r.side]), [['10 Apple St - 1A', 'Open house', 'Sun 3 Jan, 12:00 PM'], ['20 Berry St - 2B', 'Closes', 'Mon 4 Jan']]);
  check('an agent: only their own listings\' changes', sec(ann, 'since').rows.map(r => [r.name, r.text]), [['20 Berry St - 2B', 'Price changed']]);
  check('an agent: their listings, a deal first; a late one isn\'t said twice', sec(ann, 'own').rows.map(r => [r.name, r.text, r.side]), [['20 Berry St - 2B', 'Contract closing 4 Jan 2027', 'In contract'], ['10 Apple St - 1A', '', 'Active']]);
  check('the subject says how much there is', ann.subject, 'Your week: 2 things need you, 2 dates ahead');
  check('a New York agent: no development, another\'s listing, the test listing or our own purchase', /Palm House|Cedar|Dune|Test St|Elm St/.test(ann.html), false);
  check('an agent: nothing about errors', /to fix|Errors/.test(ann.html), false);
  const f1 = prop({ id: 'f1', slug: 'palm-1', label: 'Palm House - 1', market: 'FL', dev_project_id: 'd1', core: { agentIds: ['flo-fl'] } }), withF1 = rows().properties.concat(f1), FLO = who('Flo Rida', 'team', ['FL']);
  const flo = await make(FLO, { properties: withF1, devProjects: [Object.assign({}, rows().devProjects[0], { house_listing_id: 'f1' })] });
  check('one unit in a building of many doesn\'t make the whole building an agent\'s own, as on the Overview', await make(FLO, { properties: withF1 }), null);
  check('a Florida agent on a development: its step, never the land or the company\'s', [/Permit issued/.test(flo.html), /LLC|bank account/.test(flo.html)], [true, false]);
  check('an agent with nothing gets no email', await make(NED, { properties: [] }), null);
  check('nor does one whose showings couldn\'t be read, with nothing else', await make(NED, { properties: [], events: null }), null);

  /* ---------- an ops manager ---------- */
  const olga = await make(OLGA), jim = await make(JIM);
  check('an ops manager: how many listings to fix, linked', sec(olga, 'need').more, { text: '1 more listing to fix', href: P.SITE + 'match/' });
  check('a line somebody has claimed isn\'t counted', sec(await make(OLGA, { claims: [{ owner_table: 'properties', owner_id: 'n3', key: 'M3', claimed_at: NOW }] }), 'need').more, null);
  check('an ops manager: every open listing of their state by stage', sec(olga, 'own').rows.map(r => [r.name, r.items.map(i => i.name)]), [['Active (2)', ['10 Apple St - 1A', '30 Cedar St - 3C']], ['In a deal (1)', ['20 Berry St - 2B']]]);
  check('New York\'s ops manager has no other state\'s listing or development', /Dune|Palm House/.test(olga.html), false);
  check('an ops manager for two states has both, and not New York', [names(jim, 'devs'), /40 Dune Rd/.test(jim.html), /Apple|Berry|Cedar/.test(jim.html)], [['Palm House'], true, false]);

  /* ---------- marketing ---------- */
  const mia = await make(MIA);
  check('marketing opens on To make next and has no list of what is late or to fix', [mia.sections[0].key, mia.sections.some(s => s.key === 'need'), /to fix/.test(mia.html)], ['make', false, false]);

  /* ---------- nobody else ---------- */
  for (const r of ['owner', 'admin', 'site', 'shared', 'helper', undefined]) check('no "Your week" for ' + r, await make(who('Ann York', r, ['NYC'])), null);

  /* ---------- what no email may say ---------- */
  for (const [n, m] of [['agent', ann], ['ops', olga], ['ops of two states', jim], ['marketing', mia], ['Florida agent', flo]]) {
    const text = m.html.replace(/<style>.*?<\/style>/g, '').replace(/<[^>]+>/g, ' ');
    check(n + ': no price, name, note, code or "DE" or "helper"', (text.match(/\$|7[,.]?654|Zelda|asked|\bM\d+\b|\bDE\b|helper|No change in|days in Prep/g) || []), []);
    check(n + ': every link goes to the workspace', (m.html.match(/href="[^"]+"/g) || []).filter(h => !h.startsWith('href="' + P.SITE)), []);
  }
  const bad = await make(ANN, { properties: [prop({ id: 'h', slug: 'h', label: '<img src=x>"', core: { agentIds: ['ann-ny'] } })] });
  check('a name is never markup', [/<img/.test(bad.html), /&lt;img/.test(bad.html)], [false, true]);
  const blind = await make(ANN, { events: null });
  check('a failed read is never counted as a date ahead', [/1 date ahead/.test(blind.subject), /2 dates/.test(blind.subject)], [true, false]);
  check('showings that couldn\'t be read are said, never "none"', [/Showings couldn&#39;t be checked/.test(blind.html), names(blind, 'soon')], [true, ['20 Berry St - 2B', 'Showings and open houses']]);

  /* ---------- the switch and the people ---------- */
  const h = home(), OFF = { on: false, people: [], not: [] };
  check('no file is off', T.setting(h), OFF);
  for (const [n, x] of [['a damaged file', '{"on":true'], ['"on" that isn\'t true', { on: 'true', people: 'all' }], ['nobody named', { on: true }], ['an empty list', { on: true, people: [] }]]) { put(h, 'team-emails.json', x); check(n + ' is off', T.setting(h), OFF); }
  const mem = (name, role, email, o) => Object.assign({ name, role, email, active: true, markets: ['NYC'], market: 'NYC' }, o), G = '@gvcrealestateteam.com';
  const members = [mem('Ann York', 'team', 'ann' + G), mem('Olga Ops', 'ops', 'olga' + G), mem('Gone Person', 'team', 'gone' + G, { active: false }), mem('Matt', 'owner', 'matt' + G),
    mem('Site Lead', 'site', 'site@example.com'), mem('No Address', 'team', null), mem('Outside', 'team', 'x@example.com'), mem('Two', 'team', 'a' + G + ',b@example.com'), mem('App', 'helper', null)];
  const to = s => T.recipients(members, s).map(m => m.name);
  check('everyone: active team members with a team address, never the owner, a site lead or an outside address', to({ on: true, people: 'all', not: [] }), ['Ann York', 'Olga Ops']);
  check('a named few, and someone left out', [to({ on: true, people: ['Olga Ops'], not: [] }), to({ on: true, people: 'all', not: ['Olga Ops'] }), to(OFF)], [['Olga Ops'], ['Ann York'], []]);

  /* ---------- the sending ---------- */
  const R = rows(), asked = [];
  const table = { properties: R.properties, dev_projects: R.devProjects, changes: R.changes, calendar_events: R.events, members };
  const client = { select: async t => { asked.push(t); return table[t] || []; } };
  const box = f => { const got = []; return { got, ready: () => true, send: async m => { got.push(m); if (f) throw new Error('no answer'); return 'id'; } }; };
  const h1 = home(), off = box();
  check('off: nothing is read and nothing is sent', [await T.sendTeam({ cfg: { home: h1 }, client, mail: off, now: new Date(NOW), roster }), off.got.length, asked.length, fs.readdirSync(h1)], [{ ok: true, off: true, sent: 0, quiet: 0, failed: 0 }, 0, 0, []]);
  check('off: the runner has no such job', teamWeeklyJobs({ home: h1 }, client, box()), {});
  put(h1, 'team-emails.json', { on: true, people: 'all' });
  check('on, without a mail sign-in: still no job', teamWeeklyJobs({ home: h1 }, client, { ready: () => false }), {});
  check('on: the runner has the job', Object.keys(teamWeeklyJobs({ home: h1 }, client, box())), ['teamWeekly']);
  const m1 = box(), run = mail => T.sendTeam({ cfg: { home: h1 }, client, mail, now: new Date(NOW), roster });
  const got = await run(m1);
  check('on: one email each, to that person alone', [got.sent, m1.got.map(m => m.to)], [2, ['ann' + G, 'olga' + G]]);
  check('each is their own', m1.got.map(m => /Your week, (\w+)/.exec(m.html)[1]), ['Ann', 'Olga']);
  check('the tables are read once for everybody, and never a private one', [asked.filter(t => t === 'properties').length, asked.filter(t => /seller|^deal_|todos|lead_/.test(t))], [1, []]);
  const m2 = box(); await run(m2);
  check('the same week again: nobody is emailed twice', m2.got.length, 0);
  const h2 = home(), m3 = box(true); put(h2, 'team-emails.json', { on: true, people: 'all' });
  const failed = await T.sendTeam({ cfg: { home: h2 }, client, mail: m3, now: new Date(NOW), roster });
  await T.sendTeam({ cfg: { home: h2 }, client, mail: m3, now: new Date(NOW), roster });
  check('a send with no answer is counted as failed and never tried again that week', [failed.failed, failed.ok, m3.got.length], [2, false, 2]);
  const next = box(); await T.sendTeam({ cfg: { home: h2 }, client, mail: next, now: new Date('2027-01-03T23:00:00Z'), roster });
  check('the next week goes', next.got.length, 2);
  const h3 = home(), m5 = box(); put(h3, 'team-emails.json', { on: true, people: 'all' });
  const boss = { select: async t => t === 'members' ? [mem('Jo Admin', 'admin', 'jo' + G)] : table[t] || [] };
  await T.sendTeam({ cfg: { home: h3 }, client: boss, mail: m5, now: new Date(NOW), roster });
  check('an admin gets the every-market email, not a "Your week"', [m5.got.map(m => m.to), /^GVC week/.test((m5.got[0] || {}).subject), /Your week/.test((m5.got[0] || {}).html)], [['jo' + G], true, false]);
  const h4 = home(), m6 = box(); put(h4, 'team-emails.json', { on: true, people: 'all' });
  const down = { select: async t => { if (t === 'properties') throw new Error('down'); return table[t] || []; } }; let fell = false;
  try { await T.sendTeam({ cfg: { home: h4 }, client: down, mail: m6, now: new Date(NOW), roster }); } catch (e) { fell = true; }
  check('a read that failed emails nobody and leaves the week open', [fell, m6.got.length, fs.readdirSync(h4)], [true, 0, ['team-emails.json']]);
  const h5 = home(), m7 = box(); put(h5, 'team-emails.json', { on: true, people: 'all' });
  await T.sendTeam({ cfg: { home: h5, weeklyTo: ['matt' + G, 'Jo' + G] }, client: boss, mail: m7, now: new Date(NOW), roster });
  check('an admin already on the every-market email isn\'t sent it twice', m7.got.length, 0);
  const h6 = home(), m8 = box(), m9 = box(); put(h6, 'team-emails.json', { on: true, people: 'all' });
  const tooLate = await T.sendTeam({ cfg: { home: h6 }, client, mail: m8, now: new Date('2026-12-28T02:00:00Z'), roster });
  let ticks = 0; const partly = await T.sendTeam({ cfg: { home: h6 }, client, mail: m9, now: new Date(NOW), roster, clock: () => new Date(++ticks > 2 ? '2026-12-28T02:00:00Z' : NOW) });
  check('nothing goes at 21:00 or later, even when the run was due before', [tooLate.ok, m8.got.length, partly.ok, m9.got.length], [false, 0, false, 1]);
  put(h2, 'team-emails-sent.json', '{"week":'); const m4 = box(); let threw = false;
  try { await T.sendTeam({ cfg: { home: h2 }, client, mail: m4, now: new Date(NOW), roster }); } catch (e) { threw = true; }
  check('a damaged record of what was sent stops the run', [threw, m4.got.length], [true, 0]);

  /* ---------- when ---------- */
  const is = (at, last, on) => due(new Date(at), Object.assign({ de: at, scan: at, backup: at }, last), { teamWeekly: on !== false }).includes('teamWeekly');
  check('Sunday 17:59 in New York no, 18:00 and 20:59 yes, 21:00 no', ['T22:59:00Z', 'T23:00:00Z'].map(t => is('2026-12-27' + t)).concat(is('2026-12-28T01:59:00Z'), is('2026-12-28T02:00:00Z')), [false, true, true, false]);
  check('summer time: 18:00 in New York is 22:00 UTC', [is('2026-07-05T21:59:00Z'), is('2026-07-05T22:00:00Z')], [false, true]);
  check('not on another day', is('2026-12-28T23:00:00Z'), false);
  check('once a Sunday, and again the next', [is('2026-12-27T23:30:00Z', { teamWeekly: '2026-12-27T23:00:05Z' }), is('2027-01-03T23:00:00Z', { teamWeekly: '2026-12-27T23:00:05Z' })], [false, true]);
  check('never without the switch', is('2026-12-27T23:00:00Z', {}, false), false);
  check('the preview can\'t send: it never loads the mail module', /require\([^)]*mail/.test(fs.readFileSync(path.join(__dirname, '..', 'helper', 'weekly', 'preview.js'), 'utf8')), false);

  console.log(fail ? fail + ' FAILED, ' + pass + ' passed' : 'All ' + pass + ' checks passed');
  process.exit(fail ? 1 : 0);
})();
