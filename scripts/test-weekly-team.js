/* ============================================================
   The team's weekly emails (helper/weekly/, stage 13): who gets one, what each may say, the slot, and that nothing goes out while it is off.
     node scripts/test-weekly-team.js        no network, a made-up book, a fake mailbox
   ============================================================ */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const P = require('../helper/weekly/person.js'), T = require('../helper/weekly/team.js'), CH = require('../helper/weekly/changed.js');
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
  { core: Object.assign({ address: o.label, price: 7654321, sellerName: 'Zelda Seller', beds: 2, baths: 2, propertyType: 'Condo', commonCharges: 900, taxesMonthly: 800, agentIds: ['someone-else'] }, o.core) });
const rows = o => Object.assign({
  properties: [
    prop({ id: 'n1', slug: '10-a', label: '10 Apple St - 1A', core: { agentIds: ['ann-ny'] }, milestones: { exclusiveExpiresOn: { on: '2026-12-20' } }, match: { list: [{ code: 'M9', key: 'M9', text: 'Exclusive ended.', values: { exclusiveExpiresOn: '2026-12-20' } }] } }),
    prop({ id: 'n2', slug: '20-b', label: '20 Berry St - 2B', stage: 'In contract', core: { agentIds: ['ann-ny'] }, milestones: { ccOn: { on: '2027-01-04' } } }),
    prop({ id: 'n3', slug: '30-c', label: '30 Cedar St - 3C', core: { agentIds: ['someone-else'] }, match: { list: [{ code: 'M3', key: 'M3', text: 'Asana says $1; DE says $2.' }] } }),
    prop({ id: 'n4', slug: '1-test-st-1a', label: '1 Test St - 1A', core: { agentIds: ['ann-ny'] } }),
    prop({ id: 'n5', slug: '50-e', label: '50 Elm St - 5E', side: 'buy', core: { agentIds: ['ann-ny'] } }),
    prop({ id: 'j1', slug: '40-dune', label: '40 Dune Rd', market: 'NJ', core: { agentIds: ['ned-nj'] } })],
  pitches: [], documents: [], requests: [], claims: [], typed: [], feedback: [],
  devProjects: [{ id: 'd1', slug: 'palm-house', label: 'Palm House', market: 'FL', status: 'active', milestones: {}, facts: {}, overview: { open: [{ label: 'Permit issued', section: 'Construction', on: '2026-12-10' }, { label: 'LLC bank account', section: 'Purchase', on: '2026-12-29' }] } }],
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
const groups = m => (sec(m, 'need').groups || []).map(g => [g.key, g.rows.map(r => [r.name, r.side])]), group = (m, k) => (sec(m, 'need').groups || []).filter(g => g.key === k)[0] || { rows: [], say: '' };
const names = (m, k) => sec(m, k).rows.map(r => r.name);
const home = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-weekly-'));
const put = (h, n, x) => fs.writeFileSync(path.join(h, n), typeof x === 'string' ? x : JSON.stringify(x));

(async () => {
  /* ---------- a building's unit: its showings are on the Overview's line, not in these emails ---------- */
  {
    const at = id => ({ event_key: 'u-' + id, kind: 'listing_showing', starts_at: '2026-12-23T18:00:00Z', ends_at: '2026-12-23T18:30:00Z', cancelled: false, market: 'FL', property_id: id, agent_ids: [], notes_feedback: [] });
    const m = await make(JIM, { properties: [prop({ id: 'u1', slug: 'palm-b', label: '10 Palm Rd - B', market: 'FL', dev_project_id: 'd1' }), prop({ id: 'f1', slug: '12-palm', label: '12 Palm Rd', market: 'FL' })], events: [at('u1'), at('f1')] });
    check('ops: how the showings went is asked of the listing, never of a building\'s unit', group(m, 'feedback').rows.map(r => r.name), ['12 Palm Rd']);
  }
  /* ---------- an agent Asana only suggests: asked while nobody is confirmed, and not after ---------- */
  {
    const asked = async core => group(await make(ANN, { properties: [prop({ id: 'n1', slug: '10-a', label: '10 Apple St - 1A', core })] }), 'feedback').rows.map(r => r.name);
    check('a suggested agent is asked how the showings went only while nobody is confirmed', [await asked({ agentIds: [], suggestedAgentIds: ['ann-ny'] }), await asked({ agentIds: ['someone-else'], suggestedAgentIds: ['ann-ny'] })], [['10 Apple St - 1A'], []]);
  }
  /* ---------- an agent ---------- */
  const ann = await make(ANN);
  check('an agent: what is late, then the showing that waits for feedback', groups(ann), [['exclusive', [['10 Apple St - 1A', 'ended Dec 20']]], ['feedback', [['10 Apple St - 1A', 'shown Dec 23']]]]);
  check('each says what to do: an agent sends it to the ops manager, and feedback opens the showings', [/Send your ops manager/.test(group(ann, 'exclusive').say), group(ann, 'feedback').rows[0].href.endsWith('#showingsCard')], [true, true]);
  check('an agent: their dates and their own open house, in order, in New York time; a cancelled one and another agent\'s are not there',
    sec(ann, 'soon').rows.map(r => [r.name, r.text, r.side]), [['10 Apple St - 1A', 'Open house', 'Sun, Jan 3, 12:00 PM'], ['20 Berry St - 2B', 'Closes', 'Mon, Jan 4']]);
  check('an agent: only their own listings\' changes', sec(ann, 'since').rows.map(r => [r.name, r.text]), [['20 Berry St - 2B', 'Price changed']]);
  check('an agent: a listing already named above isn\'t listed again', sec(ann, 'own').rows, []);
  const more = await make(ANN, { properties: rows().properties.concat(prop({ id: 'n9', slug: '9-fig', label: '9 Fig St', core: { agentIds: ['ann-ny'] }, milestones: { listedOn: { on: '2026-11-02' }, exclusiveExpiresOn: { on: '2027-06-01' } } })) });
  check('an agent: the others, with the stage and the date that matters', [sec(more, 'own').title, sec(more, 'own').rows.map(r => [r.name, r.text, r.side])], ['Your other listings', [['9 Fig St', 'Exclusive ends Jun 1, 2027', 'Active']]]);
  check('the subject says what it is about', ann.subject, 'Your week: 1 exclusive has ended, 1 showing needs feedback');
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
  check('an ops manager: the exclusive, then each listing to fix with what is wrong, linked', [groups(olga).map(g => g[0]), group(olga, 'fix').rows.map(r => [r.name, r.text]), group(olga, 'fix').go.href], [['exclusive', 'feedback', 'fix'], [['30 Cedar St - 3C', 'Price']], P.SITE + 'match/']);
  check('a line somebody has claimed isn\'t shown', group(await make(OLGA, { claims: [{ owner_table: 'properties', owner_id: 'n3', key: 'M3', claimed_at: NOW }] }), 'fix').rows, []);
  const fixes = list => make(OLGA, { properties: [prop({ id: 'k', slug: 'k', label: '7 Kiwi St', match: { list } })] }).then(m => group(m, 'fix').rows.map(r => r.text));
  check('a detail to fix says which one', [await fixes([{ code: 'M10', key: 'M10', values: { missing: ['Listing Date'] } }, { code: 'M43', key: 'M43' }]), await fixes([{ code: 'M23', key: 'M23', values: { stage: 'Accepted offer', missing: 'AO Date' } }]), await fixes([{ code: 'M8', key: 'M8:showsheet', values: { piece: 'showsheet' } }])],
    [['No listing date. No zip code'], ['No accepted offer date'], ['Showsheet done, not ticked in Asana']]);
  {   // M45: the line itself, since its short name can't say which source; only in its own state, and gone once claimed
    const m45 = { code: 'M45', key: 'M45:exclusiveExpiresOn', values: { field: 'exclusiveExpiresOn', had: null }, text: 'Asana\'s Exclusive Expires is blank, but the signed exclusive in its Drive folder ends May 19, 2027. Put that date in Asana.' };
    const k45 = { properties: [prop({ id: 'k', slug: 'k', label: '7 Kiwi St', match: { list: [m45, { code: 'M43', key: 'M43' }] } })] };
    check('a detail that differs from its source is said in full, with no code and one full stop', await fixes([m45, { code: 'M43', key: 'M43' }]), ['Asana\'s Exclusive Expires is blank, but the signed exclusive in its Drive folder ends May 19, 2027. Put that date in Asana. No zip code']);
    check('and it is only in its own state\'s email', /Kiwi|signed exclusive/.test(((await make(JIM, k45)) || { html: '' }).html), false);
    check('and goes once somebody has claimed or fixed it', [await make(OLGA, Object.assign({ claims: [{ owner_table: 'properties', owner_id: 'k', key: m45.key, claimed_at: NOW }] }, k45)), await make(OLGA, Object.assign({ claims: [{ owner_table: 'properties', owner_id: 'k', key: m45.key, fixed_at: NOW }] }, k45))].map(m => group(m, 'fix').rows.map(r => r.text)), [['No zip code'], ['No zip code']]);
  }
  const past = await make(OLGA, { properties: [prop({ id: 'c1', slug: 'c1', label: '8 Lime St', stage: 'In contract', milestones: { ccOn: { on: '2026-12-22' } } })] });
  check('a closing that passed asks whether it closed, from the day after', [groups(past), past.subject], [[['closing', [['8 Lime St', 'was due Dec 22']]]], 'Your week: 1 closing needs confirming']);
  check('an ops manager: every open listing of their state by stage', sec(olga, 'own').rows.map(r => [r.name, r.items.map(i => i.name)]), [['In a deal (1)', ['20 Berry St - 2B']], ['Active (2)', ['10 Apple St - 1A', '30 Cedar St - 3C']]]);
  check('New York\'s ops manager has no other state\'s listing or development', /Dune|Palm House/.test(olga.html), false);
  check('an ops manager for two states has both, and not New York', [sec(jim, 'devs').rows.map(r => r.items.map(i => i.name)), /40 Dune Rd/.test(jim.html), /Apple|Berry|Cedar/.test(jim.html)], [[['Palm House']], true, false]);
  check('a building step past its date, with the day it was due', groups(jim).filter(g => g[0] === 'steps'), [['steps', [['Palm House', 'was due Dec 10']]]]);
  // P2-9: the group reads the job's next step, which workspace-data.js empties by GVC_DEVMS.canBeLate
  const palm = why => make(JIM, { devProjects: rows().devProjects.map(d => Object.assign({}, d, { schedule: { sections: [], tasks: [{ gid: '1', name: 'Permit issued', dueOn: '2026-12-10', completed: false }] }, match: { list: [{ code: 'M47', key: 'M47', text: 'x', values: { lost: why } }] } })) });
  const gone = await palm('deleted'), shut = await palm('moved'), stepsOf = m => groups(m).filter(g => g[0] === 'steps').length;
  check('a deleted Asana project: its old steps are never asked about; one only closed to us still is', [stepsOf(gone), /was due Dec/.test(gone.html), stepsOf(shut)], [0, false, 1]);
  const unit = await make(JIM, { properties: [prop({ id: 'u1', slug: 'u1', label: 'Palm House - 2', market: 'FL', dev_project_id: 'd1', stage: 'Off market' })], changes: [{ property_id: 'u1', field: 'stage', old_value: 'Live', new_value: 'Off market', at: '2026-12-24T15:00:00Z', source: 'DE' }] });
  check('a unit that came off the market is its ops manager\'s news', sec(unit, 'since').rows.map(r => [r.name, r.text]), [['Palm House - 2', 'Moved to Off market']]);

  /* ---------- found in review, 2026-12-23 ---------- */
  const nj = o => prop(Object.assign({ id: 'z', slug: 'z', label: '12 Zinc Ct - Smith', market: 'NJ', core: { agentIds: ['ned-nj'] } }, o)), rule = { code: 'M30', key: 'M30', text: 'x', values: {} };
  const cutName = await make(JIM, { properties: [nj({ match: { list: [rule] } }), nj({ id: 'y', slug: 'y', label: '14 Zinc Ct - 3B' })] });
  check('a name after an address is cut (it can be a seller\'s); a unit stays', [/Smith/.test(cutName.html), /12 Zinc Ct</.test(cutName.html), /14 Zinc Ct - 3B/.test(cutName.html)], [false, true, true]);
  const leadName = await make(JIM, { properties: [nj({ stage: 'Pitch', milestones: { pitchedOn: { on: '2026-12-22', planned: false } } })] });
  check('a Lead\'s name after its address is cut too, with no Errors line to say so', /Smith/.test(leadName.html), false);
  check('cleanNames: a Lead\'s owner is cut in every state, a unit stays', CH.cleanNames([{ id: 'a', name: '12 Zinc St - Smith' }, { id: 'b', name: '12 Zinc Ct - Smith' }, { id: 'c', name: '14 E57 - 3B' }],
    { properties: [{ id: 'a', stage: 'Pitch', market: 'NYC', label: '12 Zinc St - Smith' }, { id: 'b', stage: 'Pitch', market: 'NJ', label: '12 Zinc Ct - Smith' }, { id: 'c', stage: 'Pitch', market: 'NYC', label: '14 E57 - 3B' }] }).map(j => j.name), ['12 Zinc St', '12 Zinc Ct', '14 E57 - 3B']);
  check('a board date taken out is said', ['boardPackageOn', 'boardInterviewOn', 'boardApprovedOn'].map(k => (CH.dates([{ field: k, at: '2027-01-02', old_value: '2027-01-20' }], {}, '2027-01-03')[0] || {}).text),
    ['Board package date taken out', 'Board interview date taken out', 'Board approval date taken out']);
  const lead = n => CH.cleanNames([{ id: 'a', name: n }], { properties: [{ id: 'a', stage: 'Pitch', market: 'NJ', label: n }] })[0].name;
  check('cleanNames: however the name is joined on', ['12 Zinc Ct- Smith', '12 Zinc Ct \u2013 Smith', '12 Zinc Ct -Smith', '12 Zinc Ct (Smith)', '12 Zinc Ct, Smith', '12-14 Zinc Ct - Smith', '12 Zinc Ct\u2013Smith', '12 Zinc Ct-Smith', '12 Zinc Ct Smith', '12 Zinc Ct / Smith', '12 Zinc Ct: Smith'].map(lead), ['12 Zinc Ct', '12 Zinc Ct', '12 Zinc Ct', '12 Zinc Ct', '12 Zinc Ct', '12-14 Zinc Ct', '12 Zinc Ct', '12 Zinc Ct', '12 Zinc Ct', '12 Zinc Ct', '12 Zinc Ct']);
  const nyc = n => CH.cleanNames([{ id: 'a', name: n }], { properties: [{ id: 'a', stage: 'Pitch', market: 'NYC', label: n }] })[0].name;
  check('cleanNames: a New York street with no type is whole', ['347 West Broadway - Smith', '1 Central Park West - Smith', '200 Central Park South - Smith', '400 Park Avenue South - Smith', '404 E76 - Smith'].map(nyc), ['347 West Broadway', '1 CPW', '200 CPS', '400 PAS', '404 E76']);
  check('cleanNames: a name first is no address; a street with no type keeps one word', ['Smith - 12 Zinc Ct', '1150 Fifth - Smith', '1150 Fifth Smith'].map(lead), ['A lead', '1150 Fifth', '1150 Fifth']);
  check('cleanNames: a listing keeps its house and its unit', CH.cleanNames([{ id: 'a', name: '315 Zinc Ave (House 2) (old)' }, { id: 'b', name: '12 Zinc Ct, Unit 3B' }], { properties: ['a', 'b'].map(id => ({ id, stage: 'Live', match: { list: [rule] } })) }).map(j => j.name), ['315 Zinc Ave (House 2) (old)', '12 Zinc Ct, Unit 3B']);
  check('cleanNames: a unit stays when the town goes', /3B/.test(CH.cleanNames([{ id: 'a', name: '12 Zinc Ave - 3B, Sampleton' }], { properties: [{ id: 'a', stage: 'Pitch', market: 'NJ', label: '12 Zinc Ave - 3B, Sampleton', asana: { fields: { '\ud83d\udccd City/Hood': 'Sampleton' } } }] })[0].name), true);
  const openTask = await make(JIM, { properties: [nj({ label: '12 Zinc Ct', stage: 'Sold', match: { list: [{ code: 'M28', key: 'M28', text: 'x', values: {} }] } })], devProjects: [] });
  check('an ops manager hears of a sold listing whose task is still open', [groups(openTask).map(g => g[0]), names({ sections: [{ key: 'q', rows: group(openTask, 'open').rows }] }, 'q')], [['open'], ['12 Zinc Ct']]);
  check('and of a fact marketing waits for', group(await make(JIM, { properties: [nj({ label: '12 Zinc Ct', core: { agentIds: ['ned-nj'], beds: null } })] }), 'fix').rows.map(r => r.text), ['No beds, so marketing can\'t start']);
  const tick = { dev_project_id: 'd1', field: 'milestones', old_value: null, new_value: { on: '2026-12-23', done: true, source: 'Matt' }, at: '2026-12-24T15:00:00Z', source: 'Matt' };
  check('marketing hears nothing of a development\'s milestones', await make(MIA, { properties: [], events: [], changes: [tick] }), null);
  const land = { done: true, on: '2026-12-23', source: 'Asana' }, said = async w => JSON.stringify(await make(w, { properties: [nj({ stage: 'Live', market: 'NJ', dev_project_id: 'd1', unit: '1' })], events: [],
    devProjects: [{ id: 'd1', slug: 'oak-row', label: 'Oak Row', market: 'NJ', status: 'active', milestones: { landClosed: land, permits: Object.assign({}, land, { on: '2026-12-22' }) }, facts: {}, overview: {} }],
    changes: [{ dev_project_id: 'd1', field: 'milestones', old_value: null, new_value: land, at: '2026-12-24T15:00:00Z', source: 'Asana' }, { dev_project_id: 'd1', field: 'milestones', old_value: null, new_value: Object.assign({}, land, { on: '2026-12-22' }), at: '2026-12-24T15:00:00Z', source: 'Asana' }] }));
  check('the land purchase is never in an agent\'s email; the permits ticked the same week are, and ops hears of both', [/Land closed/.test(await said(NED)), /Permits/.test(await said(NED)), /Land closed/.test(await said(JIM))], [false, true, true]);
  const oak = async o => { const m = await make(JIM, { properties: [nj(Object.assign({ dev_project_id: 'd1' }, o))], events: [], changes: [], devProjects: [{ id: 'd1', slug: 'oak-row', label: 'Oak Row', market: 'NJ', status: 'active', house_listing_id: 'z', milestones: {}, facts: { kind: 'sfh', homes: 1 },
    overview: { steps: { done: 0, total: 3 }, open: [{ label: 'Framing', section: 'Build', on: '2027-02-10' }] } }] }); return [(m.sections.filter(s => s.key === 'devs')[0] || { rows: [] }).rows.map(r => r.name), /No steps entered|Not tracked/.test(m.html)]; };
  check('a development still being built is under Developments, and is never said to have no steps', await oak({ stage: 'Prep', asana: { section: '🏗️TJ New Dev' } }), [['No phase set yet (1)'], false]);
  check('one whose house is a listing isn\'t under Developments too', await oak({ stage: 'Live' }), [[], false]);
  const late2of = (o, changes) => make(NED, { properties: [nj(Object.assign({ dev_project_id: 'd1', stage: 'Prep', asana: { section: '🏗️TJ New Dev' } }, o))], events: [], changes: changes || [], devProjects: [{ id: 'd1', slug: 'oak-row', label: 'Oak Row', market: 'NJ', status: 'active', house_listing_id: 'z', milestones: {}, facts: { kind: 'sfh', homes: 1 },
    overview: { steps: { done: 0, total: 3 }, open: [{ label: 'Windows', on: '2026-12-01' }, { label: 'Framing', on: '2026-12-29' }] } }] }), part = (m, k) => ((m.sections.filter(s => s.key === k)[0] || {}).rows || []).map(r => r.text);
  check('an agent hears both of their development\'s late step and of the one coming up', [part(await late2of(), 'soon'), part(await late2of(), 'own')], [['Framing'], ['Past due: Windows, Dec 1']]);
  const est = { milestones: { estListingOn: { on: '2027-04-01' } } }, estNews = [{ property_id: 'z', field: 'estListingOn', old_value: null, new_value: '2027-04-01', at: '2026-12-24T15:00:00Z', source: 'Asana' }];
  check('...and with a listing date too: the late step first, then the date, which isn\'t said twice', [part(await late2of(est), 'own'), part(await late2of(est, estNews), 'own')], [['Past due: Windows, Dec 1. Expected to list Apr 1, 2027'], ['Past due: Windows, Dec 1']]);
  const lot = [['h1', '2026-12-01', 1], ['h2', '2027-04-01', 2]].map(h => prop({ id: h[0], slug: h[0], label: 'Palm House (House ' + h[2] + ')', market: 'FL', stage: 'Prep', dev_project_id: 'd1', unit: 'House ' + h[2], milestones: { estListingOn: { on: h[1] } } })), lotDev = [Object.assign({}, rows().devProjects[0], { facts: { homes: 2 } })];
  const two2 = await make(JIM, { devProjects: lotDev, properties: lot, changes: lot.map(h => ({ property_id: h.id, field: 'estListingOn', old_value: null, new_value: h.milestones.estListingOn.on, at: '2026-12-24T15:00:00Z', source: 'Asana' })) });
  check('a home whose date has passed doesn\'t hide the next one\'s', /xpected to list Apr&nbsp;1,&nbsp;2027/.test(two2.html), true);
  check('homes of one development with different dates each say which they are', /House 1: Expected to list Dec&nbsp;1[^.]*\. House 2: Expected to list Apr&nbsp;1/.test(two2.html), true);
  const far = await make(ANN, { events: [{ event_key: 'b', kind: 'buyer_showing', starts_at: '2027-01-02T17:00:00Z', cancelled: false, market: 'NYC', property_id: 'j1', agent_ids: ['ann-ny'] }] });
  check('a showing at another agent\'s listing isn\'t called unlinked', /Not linked/.test(far.html), false);
  const crowd = { select: async (t, m, c, x) => { if (t === 'changes') crowd.o = x; return []; } }; await T.readRows(crowd, new Date(NOW));
  check('the week\'s changes are read without a cap, from a start date', [crowd.o.limit, /^at=gte\./.test(crowd.o.where[0])], [undefined, true]);
  /* an admin's copy */
  const RP = require('../helper/weekly-report.js'), book = o => RP.build(Object.assign({ properties: [], pitches: [], devProjects: rows().devProjects, changes: [], documents: [] }, o), { now: new Date(NOW), today: '2026-12-27', nyToday: '2026-12-27' }).html.replace(/<[^>]+>/g, ' ').replace(/ +/g, ' ');
  const moved = { property_id: 'h1', field: 'stage', old_value: 'Prep', new_value: 'Live', at: '2026-12-24T15:00:00Z', source: 'Asana' };
  check('a development\'s home that moved stage is in What changed', /What changed.*Palm House \(House 1\) Moved to/.test(book({ devProjects: [Object.assign({}, lotDev[0], { house_listing_id: 'h1' })], properties: [Object.assign({}, lot[0], { stage: 'Live' }), lot[1]], changes: [moved] })), true);
  check('a price of 999,999 stood for none, so it is set, not raised', /Price set, /.test(book({ properties: [nj({ label: '12 Zinc Ct' })], changes: [{ property_id: 'z', field: 'price', old_value: 999999, new_value: 2000000, at: '2026-12-24T15:00:00Z', source: 'Matt' }] })), true);
  check('in an ops manager\'s too, without the figure', sec(await make(JIM, { properties: [nj({ label: '12 Zinc Ct' })], changes: [{ property_id: 'z', field: 'price', old_value: 999999, new_value: 2000000, at: '2026-12-24T15:00:00Z', source: 'Matt' }] }), 'since').rows.map(r => r.text), ['Price set']);
  check('in contract with no closing date is in For Monday, a building\'s unit isn\'t', [/In contract, no closing date (&nbsp; )*12 Zinc Ct/.test(book({ properties: [nj({ label: '12 Zinc Ct', stage: 'In contract' })] })), /no closing date/.test(book({ properties: [prop({ id: 'u', slug: 'u', label: 'Palm House - 4', market: 'FL', dev_project_id: 'd1', stage: 'In contract' })] }))], [true, false]);
  check('and a pitch\'s name is cut there too', /Smith/.test(book({ properties: [nj({ match: { list: [rule] } })], changes: [{ property_id: 'z', field: 'price', old_value: 1, new_value: 2, at: '2026-12-24T15:00:00Z', source: 'Matt' }] })), false);

  /* ---------- the last 7 days ---------- */
  const ch = (field, o, n, at, x) => Object.assign({ property_id: 'w1', field, old_value: o, new_value: n, at: '2026-12-2' + (at || 4) + 'T15:00:00Z', source: 'Asana' }, x);
  const wk = (changes, ms, w, o) => make(w || ANN, { properties: [prop(Object.assign({ id: 'w1', slug: 'w1', label: '5 Wren St', core: { agentIds: ['ann-ny'] }, milestones: ms || {} }, o))], changes }).then(m => sec(m, 'since').rows.map(r => r.text));
  check('a date says which, and what it is now', await wk([ch('exclusiveExpiresOn', '2026-12-20', '2027-03-20')], { exclusiveExpiresOn: { on: '2027-03-20' } }), ['Exclusive now ends Mar 20, 2027']);
  check('a date changed and put back says nothing', await wk([ch('ccOn', '2027-02-01', '2027-03-01', 2), ch('ccOn', '2027-03-01', '2027-02-01', 4)], { ccOn: { on: '2027-02-01' } }), []);
  check('a piece by name, once however often it was made', await wk([ch('piece:showsheet', null, 'a.pdf', 2, { source: 'Helper' }), ch('piece:showsheet', null, 'b.pdf', 4, { source: 'Helper' })]), ['New showsheet']);
  {
    const subj = (changes, o) => make(ANN, { events: [], properties: [prop(Object.assign({ id: 'w1', slug: 'w1', label: '5 Wren St', core: { agentIds: ['ann-ny'] } }, o))], changes }).then(m => m.subject);
    const piece = ch('piece:showsheet', null, 'a.pdf', 2, { source: 'Helper' });
    check('the subject reads as a sentence, whatever a home\'s one piece of news is', [await subj([], { created_at: '2026-12-24T15:00:00Z' }), await subj([ch('agentIds', ['someone-else'], ['ann-ny'])]), await subj([piece]), await subj([ch('price', 1, 2)]), await subj([ch('stage', 'Prep', 'Live')])],
      ['5 Wren St is new on the board', '5 Wren St has new agents', '5 Wren St has a new showsheet', 'the price for 5 Wren St changed', '5 Wren St moved to Active'].map(t => 'Your week: ' + t));
    const dev = (field, o, n, x) => make(JIM, { events: [], properties: [], devProjects: [Object.assign({ id: 'd1', slug: 'palm-house', label: 'Palm House', market: 'FL', status: 'active', milestones: {}, facts: {} }, x)], changes: [{ dev_project_id: 'd1', field, old_value: o, new_value: n, at: '2026-12-24T15:00:00Z', source: 'Matt' }] }).then(m => m.subject);
    check('and a development\'s', [await dev('created', null, 'active'), await dev('facts', 'Q3 2027', 'Q4 2027', { facts: { completion: 'Q4 2027' } })], ['Your week: Palm House is new on the board', 'Your week: Palm House has a new completion date']);
  }
  /* every subject and inbox line (helper/weekly/subject.js) */
  {
    const X = require('../helper/weekly/subject.js'), N = '5 Wren St', say = (t, n) => X.news(n || N, t.split('. ')).join('. ');
    const LIST = [
      ['New on the board', N + ' is new on the board'], ['Finished', N + ' is finished'], ['Moved to In contract', N + ' moved to In contract'], ['New agents', N + ' has new agents'],
      ['Price changed', 'The price for ' + N + ' changed'], ['Rent changed', 'The rent for ' + N + ' changed'], ['Price set', 'The price for ' + N + ' was set'],
      ['Price changed, agents also changed', 'The price for ' + N + ' changed. Its agents also changed'],
      ['Moved to In contract, price and agents also changed', N + ' moved to In contract. Its price and agents also changed'],
      ['Moved to In contract, price, agents and 2 details also changed, 2 new pieces ready', N + ' moved to In contract. Its price, agents and 2 details also changed. 2 new pieces are ready'],
      ['Moved to Selling, a date also changed', N + ' moved to Selling. A date also changed'], ['Price changed, 1 detail also changed', 'The price for ' + N + ' changed. 1 detail also changed'],
      ['New piece ready', 'A new piece is ready at ' + N], ['2 new pieces ready', '2 new pieces are ready at ' + N], ['Price changed, new piece ready', 'The price for ' + N + ' changed. A new piece is ready'],
      ['1 date changed', '1 date was changed at ' + N], ['2 dates changed', '2 dates were changed at ' + N], ['1 detail updated', '1 detail was updated at ' + N], ['2 details updated', '2 details were updated at ' + N], ['Details updated', 'The details for ' + N + ' were updated'],
      ['Completion date set', 'The completion date for ' + N + ' was set'], ['New completion date', N + ' has a new completion date'],
      ['Ticked off Land closed', N + ' has Land closed ticked off'], ['Ticked off Renders and Floorplans', N + ' has Renders and Floorplans ticked off'], ['Ticked off Renders', N + ' has Renders ticked off'], ['Ticked off Contracts & sales', N + ' has Contracts & sales ticked off'], ['Ticked off 3 milestones', '3 milestones were ticked off at ' + N], ['Ticked off 1 milestone', '1 milestone was ticked off at ' + N],
      ['Moved to Building, Permits / zoning and Renders ticked off, the completion date and price also changed', N + ' moved to Building. It has Permits / zoning and Renders ticked off. Its completion date and price also changed'],
      ['New showsheet', N + ' has a new showsheet'], ['New showsheet, brochure and Map', N + ' has a new showsheet, brochure and map'], ['New Signage', N + ' has new signage'], ['New Signage and showsheet', N + ' has a new showsheet and signage'], ['Moved to Off market', N + ' is off the market'], ['Moved to Off market · for now', N + ' is off the market for now'], ['Moved to Off market · lost, price also changed', N + ' is off the market (lost). Its price also changed'], ['New Just Sold postcard', N + ' has a new Just Sold postcard'], ['New Seller Package', N + ' has a new seller package'],
      ['Showsheet out of date (flip tax changed)', 'The showsheet for ' + N + ' is out of date (flip tax changed)'], ['Just Listed postcard out of date (price and beds changed)', 'The Just Listed postcard for ' + N + ' is out of date (price and beds changed)'],
      ['Expected to list Apr 1', N + ' is expected to list Apr 1'], ['Expected to list Apr 1 (was Mar 1, 2026)', N + ' is now expected to list Apr 1 (was Mar 1, 2026)'],
      ['Listing date Jan 9', 'The listing date for ' + N + ' is Jan 9'], ['Exclusive now ends Mar 20, 2027', 'The exclusive for ' + N + ' now ends Mar 20, 2027'], ['Contract closing Feb 1 (was Jan 9)', 'The contract closing for ' + N + ' is now Feb 1 (was Jan 9)'],
      ['Contract signed Dec 22', 'The contract for ' + N + ' was signed Dec 22'], ['Board package Jan 9', 'The board package for ' + N + ' is Jan 9'], ['Board interview Jan 9', 'The board interview for ' + N + ' is Jan 9'], ['Board approval Jan 9', 'The board approval for ' + N + ' is Jan 9'],
      ['Expected listing date taken out', 'The expected listing date for ' + N + ' was taken out'], ['Exclusive\'s end date taken out', 'The exclusive for ' + N + ' has no end date now'], ['Contract closing date taken out', 'The contract closing date for ' + N + ' was taken out'],
      ['Board package date taken out', 'The board package date for ' + N + ' was taken out'], ['Board interview date taken out', 'The board interview date for ' + N + ' was taken out'], ['Board approval date taken out', 'The board approval date for ' + N + ' was taken out'],
      ['House 2: Expected to list Apr 1', 'House 2 at ' + N + ' is expected to list Apr 1'],
      ['Moved to In contract. Contract closing Feb 1. New showsheet', N + ' moved to In contract. Its contract closing is Feb 1. It has a new showsheet'],
      ['Something new to us', N + ': something new to us']];
    LIST.forEach(x => check('news: ' + x[0], say(x[0]), x[1]));
    const own = (n, says, from, base) => X.news(n, says, from, base).join('. '), SC = '12 Sample Ct';
    check('a street name two towns share says its town in the sentence', [own('12 Sample Ct, Rumson', ['Price changed'], 0, SC), own('12 Sample Ct, Rumson', ['Moved to Active'], 0, SC), X.ask('undated', { name: '12 Sample Ct, Rumson' }, 1, SC), own('12 Sample Ct, Rumson', ['12 Sample Ct: Expected to list Feb 1'], 0, SC), own('9 Fig St, Penthouse B', ['Price changed'])], ['The price for 12 Sample Ct in Rumson changed', '12 Sample Ct in Rumson moved to Active', '12 Sample Ct in Rumson has no closing date', '12 Sample Ct in Rumson is expected to list Feb 1', 'The price for 9 Fig St, Penthouse B changed']);
    check('one home of a development: a St. address, the development\'s own name, and a name that begins with it', [own('Gale Homes', ['12 St. James Pl: Expected to list Feb 1']), own('12 St. James Pl', ['12 St. James Pl: Expected to list Feb 1']), own('315 Zinc Ave', ['315 Zinc Ave (House 2): Contract closing Feb 1']), own('Palm House', ['Lot 2: Contract closing Feb 2']), own('Palm House', ['Price changed', 'Lot 2: Expected to list Feb 2'])],
      ['12 St. James Pl at Gale Homes is expected to list Feb 1', '12 St. James Pl is expected to list Feb 1', 'The contract closing for 315 Zinc Ave (House 2) is Feb 1', 'The contract closing for Lot 2 at Palm House is Feb 2', 'The price for Palm House changed. Lot 2 is expected to list Feb 2']);
    check('what the inbox line adds names the home', [own(N, ['Moved to Active, price also changed', 'New showsheet'], 1), own(N, ['New agents, a date also changed, new piece ready'], 1), own(N, ['New agents'], 1)], ['The price for ' + N + ' also changed. It has a new showsheet', 'A date at ' + N + ' also changed. A new piece is ready', '']);
    /* the words themselves come from since.js and changed.js, so a form added there without a sentence here is caught */
    const SINCE = require('../assets/js/since.js'), W = require('../assets/js/workspace-data.js'), now = Date.parse(NOW), at = '2026-12-24T15:00:00Z', made = new Set();
    const fields = ['stage', 'price', 'rent', 'agentIds', 'piece:showsheet', 'piece:brochure', 'ccOn', 'listedOn', 'beds', 'baths'], k = { from: now - SINCE.WEEK, now, dateKeys: ['ccOn', 'listedOn'], factNames: ['beds', 'baths'] };
    const rowsOf = (list, n) => list.filter((f, i) => n >> i & 1).map(field => ({ property_id: 'w1', field, old_value: field === 'stage' ? 'Prep' : 1, new_value: field === 'stage' ? 'Live' : 2, at, source: 'Asana' }));
    for (let n = 1; n < 1 << fields.length; n++)
      SINCE.lines(Object.assign({ jobs: [{ id: 'w1', name: N, href: '', stage: 'Live', kind: 'sale' }], stageWord: W.stageWord, changes: rowsOf(fields, n) }, k)).forEach(l => made.add(l.text));
    const ticks = ['landClosed', 'permits', 'renders'], homeFields = ['price', 'rent', 'agentIds', 'piece:showsheet', 'piece:brochure', 'ccOn'];
    for (let n = 0; n < 1 << homeFields.length; n++) for (let t = 0; t <= 3; t++) for (let b = 0; b < 16; b++) {   // b: a phase, a completion date, one before it, other facts
      const row = (field, o, v) => ({ dev_project_id: 'd1', field, old_value: o, new_value: v, at, source: 'Matt' }), ms = {}; ticks.slice(0, t).forEach((x, i) => { ms[x] = { done: true, on: '2026-12-2' + (2 + i), source: 'Matt' }; });
      const own = Object.keys(ms).map(x => row('milestones', null, ms[x])).concat(b & 2 ? row('facts', b & 4 ? 'Q3' : null, 'Q4') : [], b & 8 ? row('facts', 'x', 'y') : [], b & 8 && b & 4 ? row('facts', 'v', 'w') : []);
      SINCE.devLines(Object.assign({ devs: [{ id: 'd1', name: N, href: '', live: true, homes: [{ id: 'w1' }], row: { id: 'd1', slug: 'd', status: 'active', facts: { completion: 'Q4' }, milestones: ms } }],
        phaseOf: r => b & 1 ? (Object.keys(r.milestones).length ? 'Building' : 'Land') : null, labels: W.DEV_LABEL, changes: rowsOf(homeFields, n).concat(own) }, k)).forEach(l => made.add(l.text));
    }
    const CHK = CH.dates(['estListingOn', 'listedOn', 'exclusiveExpiresOn', 'ccOn', 'contractOn', 'boardPackageOn', 'boardInterviewOn', 'boardApprovedOn'].map(f => ({ field: f, old_value: '2026-12-01', at })), {}, '2026-12-27')
      .concat(CH.dates(['estListingOn', 'listedOn', 'exclusiveExpiresOn', 'ccOn', 'contractOn', 'boardPackageOn', 'boardInterviewOn', 'boardApprovedOn'].map(f => ({ field: f, old_value: null, at })), Object.fromEntries(['estListingOn', 'listedOn', 'exclusiveExpiresOn', 'ccOn', 'contractOn', 'boardPackageOn', 'boardInterviewOn', 'boardApprovedOn'].map(f => [f, { on: '2027-01-09' }])), '2026-12-27'));
    CHK.forEach(d => made.add(d.text)); Object.keys(W.STALE_LABEL).forEach(t => { CH.made([{ field: 'piece:' + t }], {}).forEach(x => made.add(x)); CH.outdated({ stalePieces: [{ tool: t, words: ['price', 'beds'] }] }).forEach(x => made.add(x.text)); });
    const texts = [...made], VERB = / (is|are|was|were|has|moved|changed|also changed|now ends)( |$)/;
    const KINDS = ['^Moved to Live$', '^Moved to Building, ', '^Ticked off Land closed$', '^Ticked off Land closed and ', '^Ticked off 3 milestones', ' ticked off', '^(Price|Rent) changed$', '^New agents$', 'new piece ready$', '2 new pieces ready$', '^Completion date set$', '^New completion date$', '^Details updated$', '^1 detail updated$', '^2 details updated$', '^1 date changed$', '^2 dates changed$', 'the completion date', ' also changed', 'taken out$', 'out of date', '^Expected to list ', '^New showsheet$'];
    check('every kind of line the two files can make was tried', KINDS.filter(x => !texts.some(t => new RegExp(x).test(t))), []);
    check('and each is a sentence: no colon, a verb in every part, the name once and in the first', texts.filter(t => { const l = X.news(N, [t]); return l.some(s => /:/.test(s) || !VERB.test(s) || /^[a-z]/.test(s) || /'s /.test(s)) || l[0].split(N).length !== 2 || l.slice(1).some(s => s.indexOf(N) !== -1); }), []);
    const C = (o) => X.counts(o);
    check('one of each', C({ making: 1, blocked: 1, ending: 1, ended: 0, closing: 1, shown: 1, steps: 1, ahead: 1 }).concat(X.updates(1), X.open(1), X.jobs(1)), ['1 home is ready to make', '1 home is waiting', '1 exclusive is ending', '1 closing needs confirming', '1 showing needs feedback', '1 development is behind', '1 date is coming up', '1 update came in', '1 task is still open in Asana', '1 job is open']);
    check('two of each', C({ making: 2, blocked: 2, ending: 2, ended: 0, closing: 2, shown: 2, steps: 2, ahead: 2 }).concat(X.updates(2), X.open(2), X.jobs(2), X.jobs(0)), ['2 homes are ready to make', '2 homes are waiting', '2 exclusives are ending', '2 closings need confirming', '2 showings need feedback', '2 developments are behind', '2 dates are coming up', '2 updates came in', '2 tasks are still open in Asana', '2 jobs are open', '0 jobs are open']);
    check('exclusives ending and ended', [[1, 1], [2, 2], [0, 1], [0, 2], [0, 0]].map(x => C({ ending: x[0], ended: x[1] })[0] || ''), ['1 exclusive is ending and 1 has ended', '2 exclusives are ending and 2 have ended', '1 exclusive has ended', '2 exclusives have ended', '']);
    check('two sentences in one subject', X.line(['1 date is coming up', 'The price for ' + N + ' changed']) + '|' + X.line(['A new piece is ready at ' + N]), 'Your week: 1 date is coming up, the price for ' + N + ' changed|Your week: a new piece is ready at ' + N);
    const R = o => Object.assign({ name: N }, o);
    check('the inbox line for each group', [['exclusive', R({ side: 'ends Sat, Jan 2' })], ['exclusive', R({ side: 'ended Dec 20' })], ['closing', R({ side: 'was due Dec 22' })], ['undated', R()], ['feedback', R()], ['steps', R({ late: 1 })], ['steps', R({ late: 3 })], ['open', R(), 1], ['open', R(), 2],
      ['fix', R({ text: 'No Elliman link in Asana' })], ['fix', R({ text: 'Point Person' })], ['ready', R()], ['sure', R({ text: 'Showsheet', why: 'Exclusive ended Dec 20' })], ['wait', R({ text: 'Showsheet', why: 'Needs photos first (3 raw, none edited)' })]].map(x => X.ask(...x)),
      ['The exclusive for ' + N + ' ends Sat, Jan 2', 'The exclusive for ' + N + ' ended Dec 20', N + ' was due to close Dec 22', N + ' has no closing date', N + ' needs showing feedback', N + ' has 1 building step past due', N + ' has 3 building steps past due', N + ' is still open in Asana', N + ' and 1 more are still open in Asana',
        N + ' has details to fix: no Elliman link in Asana', N + ' has details to fix: Point Person', N + ' is ready to make', N + ' may be off the market: exclusive ended Dec 20', N + ' is waiting: needs photos first (3 raw, none edited)']);
    const src = fs.readFileSync(path.join(__dirname, '..', 'helper', 'weekly', 'person.js'), 'utf8'), keys = [...new Set([...src.matchAll(/\b(?:group|g)\('(\w+)'/g)].map(m => m[1]))].sort();
    check('every group in the email has its inbox line', keys, Object.keys(X.ASK).sort());
    const m = await make(ANN, { events: [], properties: [prop({ id: 'w1', slug: 'w1', label: N, stage: 'Live', core: { agentIds: ['ann-ny'] } })], changes: [ch('stage', 'Prep', 'Live'), ch('price', 1, 2), ch('piece:showsheet', null, 'a.pdf', 2, { source: 'Helper' })] });
    const arc = await make(ANN, { events: [], properties: [prop({ id: 'w1', slug: 'w1', label: 'The Arc', stage: 'Live', core: { agentIds: ['ann-ny'] } })], changes: [ch('stage', 'Prep', 'Live')] });
    check('a home called The keeps its capital', arc.subject, 'Your week: The Arc moved to Active');
    const twin = await make(Object.assign({}, ANN, { markets: ['NJ'] }), { events: [], properties: [['w1', 'Rumson'], ['w2', 'Avon']].map(x => prop({ id: x[0], slug: x[0], label: '12 Sample Ct', market: 'NJ', stage: 'Live', core: { agentIds: ['ann-ny'], town: x[1] } })), changes: [ch('stage', 'Prep', 'Live')] });
    check('the town that tells two homes apart reaches the subject as a place', twin && twin.subject, 'Your week: 12 Sample Ct in Rumson moved to Active');
    const inbox = x => (/<div style="display:none[^>]*>([^<&]*)/.exec(x.html) || [])[1];
    check('the subject says the first thing and the inbox line only the rest; the day is month first', [m.subject, inbox(m), /Sunday, December 27/.test(m.html)], ['Your week: ' + N + ' moved to Active', 'The price for ' + N + ' also changed. It has a new showsheet', true]);
  }
  check('a detail tidied up is not news', await wk([ch('beds', 2, 3)]), []);
  check('marketing hears a stage, not a price, a date or its own piece', await wk([ch('price', 1, 2), ch('ccOn', '2027-02-01', '2027-03-01'), ch('piece:showsheet', null, 'a.pdf', 4, { source: 'Helper' })], { ccOn: { on: '2027-03-01' } }, MIA), []);
  check('and a stage', (await wk([ch('stage', 'Prep', 'Live')], {}, MIA)).length, 1);
  check('a date that moved says what it was', await wk([ch('ccOn', '2027-02-01', '2027-03-01')], { ccOn: { on: '2027-03-01' } }), ['Contract closing Mar 1, 2027 (was Feb 1, 2027)']);
  check('the same day kept in another field is not news', await wk([ch('listedOn', '2027-02-01', null), ch('estListingOn', null, '2027-02-01')], { estListingOn: { on: '2027-02-01' } }), []);
  const two = await make(ANN, { properties: ['w1', 'w2'].map(id => prop({ id, slug: id, label: id + ' Wren St', core: { agentIds: ['ann-ny'] } })), changes: ['w1', 'w2'].map(property_id => ch('piece:showsheet', null, 'a.pdf', 4, { property_id, source: 'Helper' })) });
  check('the same news on two homes is one row', sec(two, 'since').rows.map(r => [r.name, r.items.map(i => i.name)]), [['New showsheet', ['w1 Wren St', 'w2 Wren St']]]);

  /* ---------- what is asked, and of whom ---------- */
  const ask = (o, w) => make(w || OLGA, { properties: [prop(Object.assign({ id: 'q', slug: 'q', label: '6 Quince St', core: { agentIds: ['ann-ny'] } }, o))], events: [] });
  const ending = { milestones: { exclusiveExpiresOn: { on: '2027-01-02' } } }, e1 = await ask(ending);
  check('an exclusive about to end is asked about before it does, and not again under the dates', [groups(e1), names(e1, 'soon'), e1.subject], [[['exclusive', [['6 Quince St', 'ends Sat, Jan 2']]]], [], 'Your week: 1 exclusive is ending']);
  check('an ops manager sees whose listing it is; an agent doesn\'t', [group(e1, 'exclusive').rows[0].text, group(await ask(ending, ANN), 'exclusive').rows[0].text], ['Ann', undefined]);
  check('in contract with no closing date is asked about', groups(await ask({ stage: 'In contract' })).map(g => g[0]), ['undated']);
  const old = await ask({ milestones: { exclusiveExpiresOn: { on: '2026-01-05' } }, match: { list: [{ code: 'M9', key: 'M9', text: 'x', values: { exclusiveExpiresOn: '2026-01-05' } }] } });
  check('a day almost a year ago says its year', group(old, 'exclusive').rows[0].side, 'ended Jan 5, 2026');
  const dev = await make(JIM, { devProjects: [Object.assign({}, rows().devProjects[0], { house_listing_id: 'hh' })], properties: [prop({ id: 'hh', slug: 'hh', label: 'Palm House', market: 'FL', stage: 'Prep', dev_project_id: 'd1', milestones: { estListingOn: { on: '2027-01-11' } } })] });
  check('a late development says when it is expected to list, and the date never breaks across two lines', [(group(dev, 'steps').rows[0] || {}).then, /Expected to list Jan&nbsp;11,&nbsp;2027/.test(dev.html)], ['Expected to list Jan 11, 2027', true]);

  /* ---------- marketing ---------- */
  const mia = await make(MIA);
  check('marketing opens on To make next and has no list of what is late or to fix', [mia.sections[0].key, mia.sections.some(s => s.key === 'need'), /to fix/.test(mia.html)], ['make', false, false]);

  const make1 = seen => make(MIA, { properties: [prop({ id: 'g', slug: 'g', label: '3 Gale St', de_listing_id: 7, scan: { scannedAt: NOW, found: {}, health: { counts: { photos: { usable: 9, raw: 9 } } } }, folder_state: 'linked' })], elliman: [{ de_listing_id: 7, last_seen: seen }, { de_listing_id: 8, last_seen: '2026-12-27T14:00:00Z' }] })
    .then(m => (sec(m, 'make').groups || []).map(g => [g.key, g.rows.map(r => ((r.then || '') + ' ' + r.text).split('Last on Elliman\'s site Dec 24, so check it\'s still for sale').length - 1)]));
  check('a home Elliman\'s latest read didn\'t show is never ready to make', await make1('2026-12-24T14:00:00Z'), [['sure', [1]]]);
  check('one it did show has no such line', (await make1('2026-12-27T14:00:00Z')).map(g => g[1]), [[0]]);
  check('and an unread Elliman table says nothing', (await make(MIA, { elliman: null })).html.indexOf('Last on Elliman'), -1);

  /* ---------- the look: photos, buttons, and an email without either ---------- */
  const PH = require('../helper/weekly/photos.js'), { mime } = require('../helper/mail/gmail.js'), jpg = Buffer.from('ffd8ffe0', 'hex');
  const pics = new Map([['logo', { mark: Buffer.from('mark') }], ['n1', { wide: jpg, thumb: jpg }], ['n2', { wide: jpg, thumb: jpg }]]), OPS = [{ name: 'Olga Ops', email: 'olga@gvcrealestateteam.com', markets: ['NYC'] }, { name: 'Jim Ops', email: 'jim@gvcrealestateteam.com', markets: ['NJ'] }];
  const seen = await P.build(rows(), ANN, { now: NOW, roster, ops: OPS, photos: pics }), cids = h => [...new Set((h.match(/cid:[^"]+/g) || []).map(c => c.slice(4)))].sort();
  check('the first home leads with its large photo, later ones with a small one, and each picture is carried once', [(seen.html.match(/class="wide"/g) || []).length, cids(seen.html), seen.images.map(i => i.cid).sort()], [1, cids(seen.html), cids(seen.html)]);
  check('without photos the same email has no picture and no broken one', [ann.images, /<img/.test(ann.html)], [[], false]);
  const draft = decodeURIComponent((/href="(mailto:[^"]+)"/.exec(seen.html) || [])[1] || '');
  check('an agent\'s button starts a note to their own state\'s ops manager, by name', [/^mailto:olga@gvcrealestateteam\.com\?/.test(draft), /10 Apple St - 1A/.test(draft), />Email Olga the extension</.test(seen.html), /jim@/.test(seen.html)], [true, true, true, false]);
  check('with no address for one, there is no such button and the words still say who', [/mailto:/.test(ann.html), /your ops manager/.test(ann.html)], [false, true]);
  const both = await P.build(rows({ events: [], changes: [], devProjects: [], properties: ['w1', 'w2'].map(id => prop({ id, slug: id, label: id + ' Wren St', core: { agentIds: ['ann-ny'] }, milestones: { exclusiveExpiresOn: { on: '2026-12-20' } }, match: { list: [{ code: 'M9', key: 'M9', text: 'x', values: { exclusiveExpiresOn: '2026-12-20' } }].concat(id === 'w1' ? [{ code: 'M44', key: 'M44', text: 'x', values: {} }] : []) } })) }), ANN, { now: NOW, roster, ops: OPS });
  check('one button for two homes says it is about both, and the one that left Elliman says so', [/>Email Olga about both</.test(both.html), group(both, 'exclusive').rows.map(r => [r.name, /left Elliman/.test(r.then || '')]).sort()], [true, [['w1 Wren St', true], ['w2 Wren St', false]]]);
  const shutTask = await make(JIM, { devProjects: [], properties: [prop({ id: 't', slug: 't', label: '12 Zinc Ct', market: 'NJ', stage: 'Rented', kind: 'rental' }), prop({ id: 's', slug: 's', label: '12 Zinc Ct', market: 'NJ', stage: 'Sold', match: { list: [{ code: 'M28', key: 'M28', text: 'x', values: {} }] } })], changes: [['s', 'In contract', 'Sold'], ['t', 'Live', 'Rented']].map(c => ({ property_id: c[0], field: 'stage', old_value: c[1], new_value: c[2], at: '2026-12-24T15:00:00Z', source: 'Asana' })) });
  check('a sold home whose task is still open isn\'t news a second time; another job at the same address still is', [groups(shutTask).map(g => g[0]), sec(shutTask, 'since').rows.map(r => r.text)], [['open'], ['Moved to Rented']]);
  const raw = mime({ from: 'a@b.c', to: 'd@e.f', subject: 's', html: seen.html, images: seen.images }), bound = /boundary="([^"]+)"/.exec(raw)[1], parts = raw.split('--' + bound);
  check('the message carries the page and every picture, each under its own name', [parts.length - 2, parts[parts.length - 1].trim(), parts.slice(2, -1).map(p => /Content-ID: <([^>]+)>/.exec(p)[1]).sort()], [1 + seen.images.length, '--', cids(seen.html)]);
  check('and the page comes out as it went in', Buffer.from(parts[1].split('\r\n\r\n')[1], 'base64').toString(), seen.html);
  check('no line of it is longer than mail allows', raw.split('\r\n').some(l => l.length > 998), false);
  check('a preview file has its pictures written in', /cid:/.test(PH.inline(seen.html, seen.images)), false);
  const asks = [], net = (status, body) => async u => { asks.push(u); return { ok: status === 200, arrayBuffer: async () => body }; };
  const homes = [prop({ id: 'a', de: { cover: 'https://x.test/a.jpg' } }), prop({ id: 'b', de: { cover: 'file:///c:/secret.jpg' } }), prop({ id: 'c', stage: 'Sold', de: { cover: 'https://x.test/c.jpg' } }), prop({ id: 'd', drive_folder: '../outside', photo_hero: '../../x.jpg' })];
  check('a photo that won\'t open, isn\'t a picture or is outside the home\'s folder is left out; only an open home\'s is asked for', [[...(await PH.load(homes, { driveRoot: os.tmpdir(), fetch: net(404) })).keys()], [...(await PH.load(homes, { driveRoot: os.tmpdir(), fetch: net(200, Buffer.alloc(5000, 65)) })).keys()], asks], [['logo'], ['logo'], ['https://x.test/a.jpg', 'https://x.test/a.jpg']]);
  const drive = home(); fs.mkdirSync(path.join(drive, 'Job', 'Photos'), { recursive: true });
  const real = Buffer.from((await (async () => { require('../helper/config.js'); const b = await require('playwright').chromium.launch(), g = await b.newPage({ viewport: { width: 900, height: 700 } }); await g.setContent('<body style="background:linear-gradient(#a33,#3a3)">'); const s = await g.screenshot({ type: 'jpeg' }); await b.close(); return s; })())); fs.writeFileSync(path.join(drive, 'Job', 'Photos', '1.jpg'), real);
  const cutTo = await PH.load([prop({ id: 'a', de: { cover: 'https://x.test/a.jpg' }, drive_folder: 'Job', photo_hero: 'Photos/1.jpg' }), prop({ id: 'e', de: { cover: 'https://x.test/e.jpg' } })], { driveRoot: drive, fetch: async u => /e\.jpg/.test(u) ? { ok: true, arrayBuffer: async () => real } : { ok: false } });
  const size = b => { for (let i = 2; i < b.length; i += 2 + b.readUInt16BE(i + 2)) if (b[i] === 0xff && b[i + 1] >= 0xc0 && b[i + 1] <= 0xc2) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; };
  check('Elliman\'s photo, or the one our team picked when Elliman\'s is gone, cut to both sizes', ['a', 'e'].map(k => cutTo.get(k) && [size(cutTo.get(k).wide), size(cutTo.get(k).thumb)]), [[PH.WIDE, PH.THUMB], [PH.WIDE, PH.THUMB]]);

  /* ---------- nobody else ---------- */
  for (const r of ['owner', 'admin', 'site', 'shared', 'helper', undefined]) check('no "Your week" for ' + r, await make(who('Ann York', r, ['NYC'])), null);

  /* ---------- what no email may say ---------- */
  for (const [n, m] of [['agent', ann], ['ops', olga], ['ops of two states', jim], ['marketing', mia], ['Florida agent', flo]]) {
    const text = m.html.replace(/<style>.*?<\/style>/g, '').replace(/<[^>]+>/g, ' ');
    check(n + ': no price, name, note, code or "DE" or "helper"', (text.match(/\$|7[,.]?654|Zelda|asked|\bM\d+\b|\bDE\b|helper|No change in|days in Prep/g) || []), []);
    check(n + ': every link goes to the workspace, or to a task or project in Asana', (m.html.match(/href="[^"]+"/g) || []).filter(h => !h.startsWith('href="' + P.SITE) && !/^href="https:\/\/app\.asana\.com\/0\/[\d/]+"$/.test(h)), []);
  }
  const bad = await make(ANN, { properties: [prop({ id: 'h', slug: 'h', label: '<img src=x>"', core: { agentIds: ['ann-ny'] } })] });
  check('a name is never markup', [/<img/.test(bad.html), /&lt;img/.test(bad.html)], [false, true]);
  const blind = await make(ANN, { events: null });
  check('a failed read is never counted as a date ahead', [/1 date is coming up/.test(blind.subject), /2 dates/.test(blind.subject)], [true, false]);
  check('showings that couldn\'t be read are said, never "none"', [/Showings couldn&#39;t be checked/.test(blind.html), names(blind, 'soon')], [true, ['20 Berry St - 2B', 'Showings and open houses']]);

  /* ---------- the switch and the people ---------- */
  const h = home(), OFF = { on: false, people: [], not: [] };
  check('no file is off', T.setting(h), OFF);
  for (const [n, x] of [['a damaged file', '{"on":true'], ['"on" that isn\'t true', { on: 'true', from: '2026-12-27', people: 'all' }], ['nobody named', { on: true, from: '2026-12-27' }], ['no first Sunday', { on: true, people: 'all' }], ['a date that isn\'t one', { on: true, from: 'January 10', people: 'all' }], ['an empty list', { on: true, from: '2026-12-27', people: [] }]]) { put(h, 'team-emails.json', x); check(n + ' is off', T.setting(h), OFF); }
  const mem = (name, role, email, o) => Object.assign({ name, role, email, active: true, markets: ['NYC'], market: 'NYC' }, o), G = '@gvcrealestateteam.com';
  const members = [mem('Ann York', 'team', 'ann' + G), mem('Olga Ops', 'ops', 'olga' + G), mem('Gone Person', 'team', 'gone' + G, { active: false }), mem('Matt', 'owner', 'matt' + G),
    mem('Site Lead', 'site', 'site@example.com'), mem('No Address', 'team', null), mem('Outside', 'team', 'x@example.com'), mem('Two', 'team', 'a' + G + ',b@example.com'), mem('App', 'helper', null)];
  const to = s => T.recipients(members, s).map(m => m.name);
  check('everyone: active team members with a team address, never the owner, a site lead or an outside address', to({ on: true, people: 'all', not: [] }), ['Ann York', 'Olga Ops']);
  check('a named few, and someone left out', [to({ on: true, people: ['Olga Ops'], not: [] }), to({ on: true, people: 'all', not: ['Olga Ops'] }), to(OFF)], [['Olga Ops'], ['Ann York'], []]);

  /* ---------- the sending ---------- */
  const R = rows(), asked = [];
  const table = { properties: R.properties, dev_projects: R.devProjects, changes: R.changes, calendar_events: R.events, members };
  const rpc = async () => ({ ok: true, stopped: false });
  const client = { rpc, select: async t => { asked.push(t); return table[t] || []; } };
  const box = f => { const got = []; return { got, ready: () => true, send: async m => { got.push(m); if (f) throw new Error('no answer'); return 'id'; } }; };
  const h1 = home(), off = box();
  check('off: nothing is read and nothing is sent', [await T.sendTeam({ cfg: { home: h1 }, client, mail: off, now: new Date(NOW), roster }), off.got.length, asked.length, fs.readdirSync(h1)], [{ ok: true, off: true, sent: 0, quiet: 0, failed: 0 }, 0, 0, []]);
  check('off: the runner has no such job', teamWeeklyJobs({ home: h1 }, client, box()), {});
  const hw = home(), wait = box(); asked.length = 0; put(hw, 'team-emails.json', { on: true, from: '2027-01-10', people: 'all' });
  const early = [await T.sendTeam({ cfg: { home: hw }, client, mail: wait, now: new Date(NOW), roster }), await T.sendTeam({ cfg: { home: hw }, client, mail: wait, now: new Date('2027-01-03T23:00:00Z'), roster })];
  check('on, but before its first Sunday: nothing is read and nothing goes', [early.map(r => r.off), wait.got.length, asked.length], [[true, true], 0, 0]);
  await T.sendTeam({ cfg: { home: hw }, client, mail: wait, now: new Date('2027-01-10T23:00:00Z'), roster });
  check('on its first Sunday it goes', wait.got.length, 2); asked.length = 0;
  put(h1, 'team-emails.json', { on: true, from: '2026-12-27', people: 'all' });
  check('on, without a mail sign-in: still no job', teamWeeklyJobs({ home: h1 }, client, { ready: () => false }), {});
  check('on: the runner has the job', Object.keys(teamWeeklyJobs({ home: h1 }, client, box())), ['teamWeekly']);
  const m1 = box(), run = mail => T.sendTeam({ cfg: { home: h1 }, client, mail, now: new Date(NOW), roster });
  const got = await run(m1);
  check('on: one email each, to that person alone', [got.sent, m1.got.map(m => m.to)], [2, ['ann' + G, 'olga' + G]]);
  check('each is their own', m1.got.map(m => />(\w+), \w+ things? needs?/.exec(m.html)[1]), ['Ann', 'Olga']);
  check('the tables are read once for everybody, and never a private one', [asked.filter(t => t === 'properties').length, asked.filter(t => /seller|^deal_|todos|lead_/.test(t))], [1, []]);
  const m2 = box(); await run(m2);
  check('the same week again: nobody is emailed twice', m2.got.length, 0);
  const h2 = home(), m3 = box(true); put(h2, 'team-emails.json', { on: true, from: '2026-12-27', people: 'all' });
  const failed = await T.sendTeam({ cfg: { home: h2 }, client, mail: m3, now: new Date(NOW), roster });
  await T.sendTeam({ cfg: { home: h2 }, client, mail: m3, now: new Date(NOW), roster });
  check('a send with no answer is counted as failed and never tried again that week', [failed.failed, failed.ok, m3.got.length], [2, false, 2]);
  const next = box(); await T.sendTeam({ cfg: { home: h2 }, client, mail: next, now: new Date('2027-01-03T23:00:00Z'), roster });
  check('the next week goes', next.got.length, 2);
  const h3 = home(), m5 = box(); put(h3, 'team-emails.json', { on: true, from: '2026-12-27', people: 'all' });
  const boss = { rpc, select: async t => t === 'members' ? [mem('Jo Admin', 'admin', 'jo' + G)] : table[t] || [] };
  await T.sendTeam({ cfg: { home: h3 }, client: boss, mail: m5, now: new Date(NOW), roster });
  check('an admin gets the every-market email, not a "Your week"', [m5.got.map(m => m.to), /^GVC week/.test((m5.got[0] || {}).subject), /Your week/.test((m5.got[0] || {}).html)], [['jo' + G], true, false]);
  const h4 = home(), m6 = box(); put(h4, 'team-emails.json', { on: true, from: '2026-12-27', people: 'all' });
  const down = { rpc, select: async t => { if (t === 'properties') throw new Error('down'); return table[t] || []; } }; let fell = false;
  const waited = await T.sendTeam({ cfg: { home: h4 }, client: down, mail: m6, now: new Date(NOW), roster });
  try { await T.sendTeam({ cfg: { home: h4 }, client: down, mail: m6, now: new Date('2026-12-28T01:50:00Z'), roster }); } catch (e) { fell = true; }
  check('a read that failed emails nobody, is tried again that evening, and is a failure in the last quarter of an hour', [waited.held, fell, m6.got.length, fs.readdirSync(h4)], [true, true, 0, ['team-emails.json']]);
  for (const t of ['documents', 'piece_requests', 'match_claims', 'calendar_events', 'typed_showings', 'showing_feedback', 'de_listings']) {
    let counted = 0; const no = { rpc: async (...a) => { counted++; return rpc(...a); }, select: async (x, ...a) => { if (x === t) throw new Error('down'); return client.select(x, ...a); } };
    const r = await T.sendTeam({ cfg: { home: h4 }, client: no, mail: m6, now: new Date(NOW), roster });
    check('no ' + t + ': nobody is told they have nothing to do, and nobody is counted', [r.held, m6.got.length, counted], [true, 0, 0]);
  }
  for (const [what, no] of [['the members', { rpc, select: async (t, ...a) => { if (t === 'members') throw new Error('down'); return client.select(t, ...a); } }], ['the count', Object.assign({}, client, { rpc: async () => { throw new Error('down'); } })]]) {
    const waits = {}, r = await T.sendTeam({ cfg: { home: h4 }, client: no, mail: m6, now: new Date(NOW), roster, waits }); let msg = '', asked = 0;
    const rest = await T.sendTeam({ cfg: { home: h4 }, client: { rpc, select: async (...a) => { asked++; return client.select(...a); } }, mail: m6, now: new Date(Date.parse(NOW) + 60000), roster, waits });
    try { await T.sendTeam({ cfg: { home: h4 }, client: no, mail: m6, now: new Date('2026-12-28T01:50:00Z'), roster, waits }); } catch (e) { msg = 'failed'; }
    check('no answer about ' + what + ': tried again in ten minutes, and a failure at the end', [r.held, rest.held, asked, msg, m6.got.length], [true, true, 0, 'failed', 0]);
  }
  const back = await T.sendTeam({ cfg: { home: h4 }, client, mail: m6, now: new Date(NOW), roster });
  check('and once it can be read, the same evening\'s go, one each', [back.sent, m6.got.length], [2, 2]);
  { const h = home(), m = box(); put(h, 'team-emails.json', { on: true, from: '2026-12-27', people: 'all' });
    const r = await T.sendTeam({ cfg: { home: h }, client: { rpc, select: async x => { if (x === 'lead_state') throw new Error('down'); return boss.select(x); } }, mail: m, now: new Date(NOW), roster });
    check('the same for an admin\'s every-market email', [r.held, m.got.length], [true, 0]); }
  const h5 = home(), m7 = box(); put(h5, 'team-emails.json', { on: true, from: '2026-12-27', people: 'all' });
  await T.sendTeam({ cfg: { home: h5, weeklyTo: ['matt' + G, 'Jo' + G] }, client: boss, mail: m7, now: new Date(NOW), roster });
  check('an admin already on the every-market email isn\'t sent it twice', m7.got.length, 0);
  {   // stopped at 50 in an hour (notices.js): nothing is sent, and the week stays open
    const h = home(), mh = box(); put(h, 'team-emails.json', { on: true, from: '2026-12-27', people: 'all' });
    const no = Object.assign({}, client, { rpc: async () => ({ ok: false, stopped: true }) }), NT = require('../helper/notices.js');
    const r = await T.sendTeam({ cfg: { home: h }, client: no, mail: mh, now: new Date(NOW), roster }); NT.state.held = false;
    const again = await T.sendTeam({ cfg: { home: h }, client, mail: mh, now: new Date(NOW), roster });
    check('stopped: no email, and the same week goes once it is started again', [r.held, r.sent, again.sent > 0, mh.got.length === again.sent], [true, 0, true, true]);
  }
  const h6 = home(), m8 = box(), m9 = box(); put(h6, 'team-emails.json', { on: true, from: '2026-12-27', people: 'all' });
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
