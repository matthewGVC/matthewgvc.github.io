/* ============================================================
   Tests for assets/js/workspace-data.js: database rows → the jobs, numbers,
   tasks and sync status the /workspace/ pages draw. Made-up rows only.

   Plain Node:  node scripts/test-workspace-data.js
   ============================================================ */
'use strict';

require('./pretend-clock.js').pin('2026-12-15T17:00:00Z');   // the words below hold fixed dates, so the day is fixed too
process.env.TZ = 'America/New_York';   // dates are shown in the office's local time, not UTC
const W = require('../assets/js/workspace-data.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const TODAY = '2026-10-20';
const props = [
  { id: 'p1', slug: '100-example-st-residence-4a', label: '100 Example St 4A', kind: 'sale', market: 'NYC', stage: 'In contract', stage_source: 'DE',
    de: { status: 'ActiveUnderContract', price: 4500000, beds: 4, baths: 4 },
    de_listing_id: '9001', drive_folder: 'GVC - New York/Building Information/100 Example St/4A', folder_state: 'linked',
    scan: { weeks: { '2026-09-07': 58, '2026-09-14': 9 }, found: { floorplan: '2026-09-15', showsheet: '2026-09-14' } },
    asana_gid: '1201', asana: { gid: '1201', permalink: 'https://app.asana.com/0/1/1201', checklist: [] },
    milestones: { closedOn: { on: '2026-12-15', planned: true }, listedOn: { on: '2026-09-17', planned: false }, contractOn: { on: '2026-10-12', planned: false } },
    match: { list: [
      { code: 'M3', key: 'M3', text: 'Asana says $4,750,000; DE says $4,500,000.', values: { asana: 4750000, de: 4500000 }, fixAt: 'Asana', who: ['Elyse Gutman'], since: '2026-10-13' },
      { code: 'M7', key: 'M7:drive', text: 'Asana\'s Drive Link is empty; paste https://drive.google.com/x', values: { field: 'Drive Link', paste: 'https://drive.google.com/x' }, fixAt: 'Asana', who: [], since: '2026-10-14' },
      { code: 'M17', key: 'M17:price', text: 'You typed $4,400,000 for the price; DE says $4,500,000.', values: { matt: 4400000, de: 4500000 }, fixAt: 'Matt', who: ['Elyse Gutman'], since: '2026-10-15' },
      { code: 'M5', key: 'M5:closedOn', text: 'Closing dates differ.', values: { asana: '2026-12-15', de: '2026-12-01' }, fixAt: 'DE', who: ['Elyse Gutman'], since: '2026-10-16' }],
      dismissed: { 'M17:price': { values: { matt: 4400000, de: 4500000 }, reason: 'Agent texted the new price', by: 'MB', at: '2026-10-16' },
        'M5:closedOn': { values: { asana: '2026-12-10', de: '2026-12-01' }, reason: 'old', by: 'MB', at: '2026-10-01' } } },
    core: { address: '100 EXAMPLE ST', unit: '4A', neighborhood: 'Carnegie Hill', price: 4500000, beds: 4, baths: 4, agentIds: ['elyse-gutman'] } },
  { id: 'p2', slug: '20-sample-ave-7b', label: '20 Sample Ave 7B', kind: 'rental', market: 'NYC', stage: 'Live', stage_source: 'DE',
    core: { address: '20 Sample Ave', unit: '7B', price: 5000, suggestedAgentIds: ['sam-agent'] }, de_listing_id: '9002', drive_folder: null, folder_state: 'unlinked',
    asana_gid: '1202', asana: { gid: '1202', projectGid: '55', permalink: 'javascript:alert(1)' } },
  { id: 'p3', slug: '12-sample-lane', label: '12 Sample Lane', kind: 'sale', market: 'NJ', stage: 'Live', stage_source: 'seed',
    core: { address: '12 Sample Lane' }, de_listing_id: null, drive_folder: 'GVC - New Jersey/x', folder_state: 'broken' },
  { id: 'p4', slug: 'old', label: 'Old', kind: 'sale', market: 'NYC', stage: 'Sold', stage_source: 'DE', core: { address: '1 Old St' }, de_listing_id: '9004', folder_state: 'linked', drive_folder: 'x' },
  { id: 'p7', slug: 'asana-sold', label: 'Asana Sold', kind: 'sale', market: 'NJ', stage: 'Sold', stage_source: 'Asana', core: { address: '3 Asana Rd' }, de_listing_id: '9007', folder_state: 'linked', drive_folder: 'x7' },
  { id: 'p5', slug: 'gone', label: 'Gone', kind: 'sale', market: 'NYC', stage: 'Archived', core: { address: '2 Gone St' }, folder_state: 'linked', drive_folder: 'y' },
  { id: 'p6', slug: 'library-only', label: '123 Street', kind: 'sale', stage: null, core: { address: '123 Street' }, folder_state: 'unlinked' }
];
const pitches = [{ id: 'q1', slug: '90-pitch-st-11b-2026-08-04', label: '90 Pitch St 11B', market: 'NYC', pitched_on: '2026-08-04', outcome: 'open', folder_state: 'linked', drive_folder: 'z' },
  { id: 'q2', slug: 'won-pitch', label: '100 Example St 4A', market: 'NYC', pitched_on: '2026-06-08', outcome: 'won', won_property_id: 'p1', folder_state: 'linked', drive_folder: 'w' }];
const devs = [{ id: 'd1', slug: '619-example-ave', label: '619 Example Ave', market: 'NJ', milestones: { renders: { done: true, on: '2026-05-21' }, architecturals: { done: true } }, folder_state: 'linked', drive_folder: 'v',
  next_milestone: { key: 'finishes', name: 'Finishes selected', dueOn: '2026-11-02', family: 'NJ', slips: { g1: { count: 2, days: 10 }, g2: { count: 1, days: 4 } }, early: [] }, overview: { steps: { done: 3, total: 12 } },
  milestone_hints: [{ key: 'floorplans', date: '2026-09-01', approx: false, rule: 'tick', source: 'Asana: Floorplans done', asanaGid: 'g9' }],
  match: { list: [{ code: 'M12', key: 'M12:g7', text: 'Permits is 20 days past due in Asana.', values: { due: '2026-09-30' }, fixAt: 'Asana', who: ['Pat Builder'], since: '2026-10-14' }], dismissed: {} } },
  { id: 'd2', slug: 'west-example', label: 'West Example', market: 'FL', milestones: { agreement: { done: true, on: '2026-01-10' }, groundbreaking: { on: '2026-12-01', planned: true } }, folder_state: 'linked', drive_folder: 'u' }];
const changes = [
  { id: 'c1', property_id: 'p1', at: '2026-06-08T12:00:00Z', field: 'stage', new_value: 'Prep', source: 'seed' },
  { id: 'c2', property_id: 'p1', at: '2026-09-17T12:00:00Z', field: 'stage', old_value: 'Prep', new_value: 'Live', source: 'DE' },
  { id: 'c3', property_id: 'p1', at: '2026-10-12T07:00:00Z', field: 'stage', old_value: 'Live', new_value: 'In contract', source: 'DE' },
  { id: 'c4', property_id: 'p1', at: '2026-10-13T07:00:00Z', field: 'price', old_value: 4750000, new_value: 4500000, note: 'Price reduced 5.3% on DE', source: 'DE' },
  { id: 'c5', pitch_id: 'q1', at: '2026-08-04T12:00:00Z', note: 'Pitched', source: 'seed' }
];

const NAMES = { 'elyse-gutman': 'Elyse Gutman', 'sam-agent': 'Sam Agent' };
const jobs = W.buildJobs({ properties: props, pitches, devProjects: devs, changes }, TODAY, { agentName: id => NAMES[id] || null });
const J = id => jobs.find(j => j.id === id) || {};

/* ---------- which jobs ---------- */
check('library rows without a stage stay off', jobs.some(j => j.id === 'p6'), false);
check('archived hidden by default', jobs.some(j => j.id === 'p5'), false);
check('archived on request', W.buildJobs({ properties: props, pitches, devProjects: devs, changes }, TODAY, { archived: true }).some(j => j.id === 'p5'), true);
// 0018: an archived development, the same way
const archDev = [{ id: 'da', slug: 'old-dev', label: 'Old Dev', market: 'NJ', milestones: {}, archived_at: '2026-10-30T14:00:00Z' }];
check('archived development hidden by default', W.buildJobs({ properties: [], pitches: [], devProjects: archDev, changes: [] }, TODAY).length, 0);
check('archived development on request, staged Archived', W.buildJobs({ properties: [], pitches: [], devProjects: archDev, changes: [] }, TODAY, { archived: true })
  .map(j => [j.id, j.stage, j.archived]), [['da', 'Archived', true]]);
check('won pitch folds into its listing', jobs.some(j => j.id === 'q2'), false);
check('types', ['p1', 'p2', 'q1', 'd1'].map(id => J(id).type), ['listing', 'rental', 'pitch', 'development']);
// stage 2: Asana's task name is the name (its label); an Elliman-only unit's label is the rule's too
const nameOf = p => (W.buildJobs({ properties: [Object.assign({ id: 'n', slug: 'n', stage: 'Live', kind: 'sale' }, p)] }, TODAY)[0] || {}).name;
check("a linked deal's name is its label", [nameOf({ label: '400 E59 - 3H', asana_gid: 'g-1', core: { address: '400 East 59th Street', unit: '3H' } }),
  nameOf({ label: '200 E Boca Raton Rd - B', dev_project_id: 'd-lr', core: { address: '200 E Boca Raton Rd', unit: 'B' } })], ['400 E59 - 3H', '200 E Boca Raton Rd - B']);
check('a row with no Asana task keeps the address form', nameOf({ label: 'Whatever, Residence 3H', core: { address: '400 EAST 59TH STREET', unit: '3H' } }), '400 East 59th Street 3H');

/* ---------- the stage list (S6) ---------- */
check('listing stages are the new list', W.STAGES, ['Prep', 'Live', 'Accepted offer', 'In contract', 'Sold', 'Rented', 'Off market', 'Archived']);
check('old stage names are gone', ['Won', 'Floorplan', 'Showsheet', 'Photos', 'Brochure'].filter(s => W.STAGES.indexOf(s) !== -1 || J('p1').steps.indexOf(s) !== -1), []);
check('a listing\'s steps start at the pitch', J('p1').steps, ['Pitch', 'Prep', 'Live', 'Accepted offer', 'In contract', 'Sold']);
check('a rental ends at Rented', J('p2').steps[J('p2').steps.length - 1], 'Rented');
check('development milestones are D66\'s 18, in order', W.DEV_KEYS, require('../assets/js/asana-map.js').MILESTONES);
check('accepted offer chip', W.buildJobs({ properties: [{ id: 'x', slug: 'x', label: 'x', stage: 'Accepted offer', core: {} }] }, TODAY)[0].chip, 'contract');

/* ---------- deal dates (S7) ---------- */
check('deal dates in date order, with labels', J('p1').dates, [
  { key: 'listedOn', label: 'Listed', on: '2026-09-17', planned: false },
  { key: 'contractOn', label: 'Contract signed', on: '2026-10-12', planned: false },
  { key: 'closedOn', label: 'Closed (date ahead)', on: '2026-12-15', planned: true }]);
check('CC Date reads Contract closing, done or planned; a change row reads Closed date', [
  W.buildJobs({ properties: [{ id: 'x', slug: 'x', label: 'x', stage: 'In contract', core: {}, milestones: { ccOn: { on: '2026-10-01' } } }] }, TODAY)[0].dates.map(d => d.label),
  W.buildJobs({ properties: [{ id: 'x', slug: 'x', label: 'x', stage: 'In contract', core: {}, milestones: { ccOn: { on: '2027-01-01' } } }] }, TODAY)[0].dates.map(d => d.label),
  W.fieldLabel('closedOn'), W.fieldLabel('ccOn')], [['Contract closing'], ['Contract closing'], 'Closed date', 'Contract closing date']);
check('a date after today is planned, whatever was stored', W.buildJobs({ properties: [{ id: 'x', slug: 'x', label: 'x', stage: 'Live', core: {},
  milestones: { listedOn: { on: '2026-10-30', planned: false }, exclusiveOn: { on: '2026-10-01', planned: true } } }] }, TODAY)[0].dates.map(d => [d.key, d.planned]),
  [['exclusiveOn', false], ['listedOn', true]]);
check('no milestones, no dates', J('p3').dates, []);

/* ---------- Asana link, agents, mismatches ---------- */
check('Asana link: the permalink', J('p1').asanaUrl, 'https://app.asana.com/0/1/1201');
check('Asana link: built from the gid when the permalink isn\'t a web link', J('p2').asanaUrl, 'https://app.asana.com/0/55/1202');
check('Asana link: none when not linked', J('p3').asanaUrl, null);
check('agents: confirmed, else suggested from Asana', [J('p1').agents, J('p2').agents, J('p3').agents], [['Elyse Gutman'], ['Sam Agent'], []]);
check('mismatches: dismissed at the same values left out', [J('p1').mismatches, J('p1').match.map(m => m.key)], [3, ['M3', 'M7:drive', 'M5:closedOn']]);
check('mismatches: none stored, none counted', [J('p3').mismatches, J('p3').match], [0, []]);
check('mismatch total', W.overviewStats(jobs).mismatches, 4);

/* ---------- developments (D66, D67) ---------- */
check('development: next milestone from Asana', J('d1').next, { key: 'finishes', label: 'Finishes', on: '2026-11-02', overdue: false });
check('development: slips counted', J('d1').slips, 3);
check('development: progress is the furthest of six phases begun (Design, though no agreement was ever ticked)', J('d1').progress, { done: 2, total: 6 });
check('development: steps done', J('d1').work, { done: 3, total: 12 });
check('development: hints waiting for Matt', J('d1').hints, 1);
check('development: next from its own planned milestones without Asana', [J('d2').next, J('d2').slips, J('d2').construction], [{ key: 'groundbreaking', label: 'Groundbreaking', on: '2026-12-01', overdue: false }, 0, null]);
check('development: its mismatches count', J('d1').mismatches, 1);

/* ---------- what a row shows ---------- */
check('name: DE capitals made readable', J('p1').name, '100 Example St 4A');
check('href per job', [J('p1').href, J('q1').href, J('d1').href], ['job/?listing=100-example-st-residence-4a', 'job/?pitch=90-pitch-st-11b-2026-08-04', 'job/?dev=619-example-ave']);
check('price and rooms from DE', [J('p1').price, J('p1').rooms], ['$4,500,000', '4 bd · 4 ba']);
check('rental price per month', J('p2').price, '$5,000/mo');
check('chip', [J('p1').chip, J('p2').chip, J('p4').chip, J('q1').chip], ['contract', 'live', 'sold', 'pre']);
check('stage dates from the change log; the first stage, with nothing before it, has no day', J('p1').done, { Live: '2026-09-17', 'In contract': '2026-10-12' });
{
  // the day the workspace first saw a listing is not the day it got to its stage (Dec 27: 210 RSD - 10H and two sales of 2025 said so)
  const first = (over, moves) => W.buildJobs({ properties: [Object.assign({ id: 'f1', slug: 'f1', label: '9 Seen St', kind: 'sale', market: 'NYC', core: { address: '9 Seen St' }, milestones: {} }, over)], pitches: [], devProjects: [],
    changes: moves.map((x, i) => ({ id: 'f' + i, property_id: 'f1', field: 'stage', at: x[2] + 'T15:00:00Z', old_value: x[0], new_value: x[1], source: 'Asana' })) }, TODAY, { archived: true })[0];
  const deal = first({ stage: 'In contract', milestones: { contractOn: { on: '2026-10-05' } } }, [[null, 'Accepted offer', '2026-10-01'], ['Accepted offer', 'In contract', '2026-10-08']]);
  check('first seen at Accepted offer: that stage has no day, the next has Asana\'s', deal.done, { 'In contract': '2026-10-05' });
  const old = first({ stage: 'Sold' }, [[null, 'Sold', '2026-10-01']]);
  check('first seen when it was already sold: no year is claimed', [old.archivedWhy, old.movedOn, old.done], ['Sold', null, {}]);
  const off = first({ stage: 'Off market' }, [[null, 'Live', '2026-10-01'], ['Live', 'Off market', '2026-10-09']]);
  check('off the market: it still shows it was active, with no day for that', [off.steps, off.done], [['Pitch', 'Prep', 'Live', 'Off market'], { 'Off market': '2026-10-09' }]);
}
check('changeTitle: a piece made says so, never the field or the file\'s name', [W.changeTitle({ field: 'piece:showsheet', new_value: 'Showsheet - 9 Seen St - 2026-10-01.pdf', note: 'Showsheet made' }), W.changeTitle({ field: 'piece:brochure', new_value: 'x.pdf' })], ['Showsheet made', 'A piece was made']);
check('changeTitle: a development\'s own fact says which, and what it was', [['Q4 2027', 'Q1 2028', 'Completion set by hand.'], ['Q4 2027', null, 'Completion cleared.'], [null, 9, 'Units set by hand.'], ['2027-06-30', '2027-07-30', 'Completion set by hand.'], [null, 'sfh', 'What it is: House.']].map(x => W.changeTitle({ field: 'facts', old_value: x[0], new_value: x[1], note: x[2] })),
  ['Completion Q4 2027 → Q1 2028', 'Completion cleared, it was Q4 2027', 'Units set to 9', 'Completion Jun 30, 2027 → Jul 30, 2027', W.changeTitle({ field: 'facts', old_value: null, new_value: 'sfh' })]);
check('changeTitle: what a development is, in words; its budget sheet, never the sheet\'s id (s3)', [W.changeTitle({ field: 'kind', old_value: 'sfh', new_value: 'multi' }), W.changeTitle({ field: 'kind', old_value: 'sale', new_value: 'rental' }), W.changeTitle({ field: 'budget_sheet', old_value: null, new_value: '1aB2cD3eF4gH5iJ6kL7mN8oP9qR0' }), W.changeTitle({ field: 'budget_sheet', old_value: 'x', new_value: null })],
  ['What it is House → Building', 'Sale or rental Sale → Rental', 'Budget sheet linked', 'Budget sheet link removed']);
check('changeTitle: a rename in Asana, and one that failed: never "cleared"', [W.changeTitle({ field: 'asana name', old_value: '9 Seen Street', new_value: '9 Seen St', note: 'Renamed in Asana' }), W.changeTitle({ field: 'asana name', old_value: '9 Seen Street', new_value: null, note: 'Not renamed in Asana: Asana answered 500' })], ['Renamed in Asana: 9 Seen Street → 9 Seen St', 'A rename in Asana didn\'t go through']);
check('changeTitle: a rename the log keeps no name of is a change, never cleared', [W.changeTitle({ field: 'label', old_value: null, new_value: null, note: 'Renamed in Asana' }), W.changeTitle({ field: 'address', old_value: null, new_value: null, note: 'Renamed in Asana' }), W.changeTitle({ field: 'address', old_value: '1 Test St', new_value: null })].map(s => / (changed|cleared)$/.exec(s)[1]), ['changed', 'changed', 'cleared']);
check('changeTitle: a value saved again as it was is said once, never "1963 → 1963"', W.changeTitle({ field: 'yearBuilt', old_value: 1963, new_value: 1963 }), 'Year built set to 1963');
check('pitch dates fold in', J('p1').done.Pitch, undefined);
check('pitched date shown on the listing', J('p1').pitchedOn, '2026-06-08');
check('step index', [J('p1').stageIdx, J('q1').stageIdx], [4, 0]);
check('development phases', [J('d1').steps.length, J('d1').stageIdx, J('d1').stage], [6, 1, 'Design']);
check('last activity', J('p1').last, '2026-10-13');
check('activity from the scan', J('p1').activity, { '2026-09-07': 58, '2026-09-14': 9 });
check('status bars for the timeline', J('p1').bars.map(b => [b.s, b.from, b.to]),
  [['pitch', '2026-06-08', '2026-06-08'], ['won', '2026-06-08', '2026-09-17'], ['live', '2026-09-17', '2026-10-12'], ['contract', '2026-10-12', null]]);
check('ticks for pieces found', J('p1').ticks.map(t => t.label), ['Showsheet', 'Floorplan']);

check('DE status in DE words', [W.deLabel('Active'), W.deLabel('ActiveUnderContract'), W.deLabel('Pending'), W.deLabel(null)], ['Active', 'Contract signed', 'Pending', '']);
/* ---------- flags and tasks ---------- */
check('flags', [J('p1').flags, J('p2').flags.map(f => f.t), J('p3').flags.map(f => f.t)], [[], ['Link folder'], ['Relink folder', 'Match DE']]);
const tasks = W.taskFlags(jobs);
check('tasks', tasks.map(t => t.job + ': ' + t.text), [
  '20 Sample Ave 7B: Link the Drive folder',
  '12 Sample Lane: Relink the folder (moved or renamed)',
  '12 Sample Lane: Match to a DE listing'
]);
check('no "Archive the job?" line: closed deals archive themselves (stage 4)', tasks.some(t => t.kind === 'archive' || /Archive the job/.test(t.text)), false);
check('no won-or-lost task for pitches (D32)', tasks.some(t => /won or lost/i.test(t.text)), false);

/* ---------- numbers and recent changes ---------- */
check('stats', W.overviewStats(jobs), { live: 2, contract: 1, toLink: 2, total: 8, mismatches: 4 });
check('recent', W.recentChanges(changes, jobs, 2).map(r => [r.job, r.title, r.when]), [
  ['100 Example St 4A', 'Price $4,750,000 → $4,500,000', '2026-10-13'], ['100 Example St 4A', 'Stage moved to In contract', '2026-10-12']]);

/* ---------- change-log words (Slice 3, S19) ---------- */
const nm = id => ({ 'katie-cook': 'Katie Cook', 'john-gasdaska': 'John Gasdaska' })[id] || null;
check('changeTitle: stage 5 lines (facts moved to a building, hand values cleared, a building\'s own change)', [
  W.changeTitle({ field: 'buildingFacts', note: '3 facts now held by 100 Example St', source: 'Helper' }),
  W.changeTitle({ field: 'readonly-clear', note: '1 hand-typed value cleared', source: 'Helper' }),
  W.changeTitle({ field: 'buildingFacts', source: 'Helper' }),
  W.changeTitle({ building_id: 'b1', field: 'petPolicy', old_value: null, new_value: 'No pets', source: 'Building' }),
  W.changeTitle({ building_id: 'b1', field: 'petPolicy', old_value: 'No pets', new_value: 'Cats only' }),
  W.changeTitle({ building_id: 'b1', field: 'storage', new_value: 'Cage 12' })
].map(x => x), [
  '3 facts now held by 100 Example St', '1 hand-typed value cleared', 'Facts now held by the building',
  'Building: Pets set to No pets', 'Building: Pets No pets → Cats only', 'Building: Storage changed'
]);
check('changeTitle: those lines never say helper or DE', [W.changeTitle({ field: 'buildingFacts', source: 'Helper' }), W.changeTitle({ building_id: 'b1', field: 'keys', new_value: 'x' })].some(t => /helper|\bDE\b/i.test(t)), false);
check('changeTitle: words for each kind of change', [
  W.changeTitle({ field: 'agentIds', old_value: [], new_value: ['john-gasdaska', 'katie-cook'] }, nm),
  W.changeTitle({ field: 'agentIds', new_value: ['gone-id'] }, nm),
  W.changeTitle({ field: 'agentIds', new_value: [] }, nm),
  W.changeTitle({ field: 'photo_hero', new_value: 'Photos/Edited/03.jpg' }),
  W.changeTitle({ field: 'beds', old_value: 3, new_value: 4 }),
  W.changeTitle({ field: 'taxesMonthly', old_value: null, new_value: 1250 }),
  W.changeTitle({ field: 'price', old_value: 2250000, new_value: null }),
  W.changeTitle({ field: 'interiorFeatures', new_value: ['Washer'] }),
  W.changeTitle({ field: 'milestones', note: 'Permits / zoning ticked by hand: Oct 3.' }),
  W.changeTitle({ field: 'floorplan', new_value: { version: 3, note: 'bigger kitchen' } }),
  W.changeTitle({ field: null, note: 'Katie says the price drops Friday' }),
  W.changeTitle({ field: 'price', old_value: 4750000, new_value: 4500000 })
], ['Agents: John Gasdaska, Katie Cook', 'Agents: Unknown agent (gone-id)', 'Agents cleared', 'Photo picks saved', 'Beds 3 → 4',
  'Taxes per month set to $1,250', 'Price cleared', 'Interior features changed', 'Permits / zoning ticked by hand: Oct 3.', 'Floorplan v3 recorded',
  'Katie says the price drops Friday', 'Price $4,750,000 → $4,500,000']);

/* ---------- change-log words: every field in plain words with its value (slice3 tune-up 1) ---------- */
check('changeTitle: sync fields in plain words', [
  W.changeTitle({ field: 'mlsId', old_value: null, new_value: '123456', source: 'DE' }),
  W.changeTitle({ field: 'de_stage', old_value: 'Live', new_value: 'In contract', source: 'DE' }),
  W.changeTitle({ field: 'exclusiveOn', old_value: null, new_value: '2026-05-27', source: 'Asana' }),
  W.changeTitle({ field: 'estListingOn', old_value: '2026-06-01', new_value: '2026-06-15', source: 'Asana' }),
  W.changeTitle({ field: 'acceptedOfferOn', old_value: null, new_value: '2026-09-03', source: 'Asana' }),
  W.changeTitle({ field: 'boardApprovedOn', old_value: '2026-10-01', new_value: null, source: 'Asana' }),
  W.changeTitle({ field: 'asana_gid', old_value: null, new_value: '1201', note: 'Linked to Asana', source: 'Asana' }),
  W.changeTitle({ field: 'kind', old_value: null, new_value: 'sale', source: 'Asana' }),
  W.changeTitle({ field: 'kind', old_value: 'sale', new_value: 'rental', source: 'Asana' }),
  W.changeTitle({ field: 'market', old_value: null, new_value: 'NJ', source: 'Asana' }),
  W.changeTitle({ field: 'county', old_value: null, new_value: 'Monmouth', source: 'Asana' }),
  W.changeTitle({ field: 'closeDate', old_value: null, new_value: '2026-10-02', source: 'DE' }),
  W.changeTitle({ field: 'pitched_on', old_value: null, new_value: '2026-09-10', source: 'Asana' }),
  W.changeTitle({ field: 'outcome', old_value: 'open', new_value: 'not won', source: 'Asana' }),
  W.changeTitle({ field: 'yearBuilt', old_value: null, new_value: 2007, source: 'DE' }),
  W.changeTitle({ field: 'state', old_value: null, new_value: 'NJ', source: 'Asana' })
], ['MLS number set to 123456', 'DE stage moved to In contract', 'Exclusive date set to May 27', 'Est. listing date Jun 1 → Jun 15',
  'Accepted offer date set to Sep 3', 'Board approval date cleared', 'Linked to Asana', 'Sale or rental set to Sale', 'Sale or rental Sale → Rental',
  'Market set to NJ', 'County set to Monmouth', 'DE closing date set to Oct 2', 'Pitch date set to Sep 10', 'Outcome Open → Not won',
  'Year built set to 2007', 'State set to NJ']);
check('changeTitle: an unknown field is humanised, never raw', [
  W.changeTitle({ field: 'someNewField', old_value: null, new_value: 'x' }),
  W.changeTitle({ field: 'other_new_thing', old_value: 'a', new_value: 'b' }),
  W.changeTitle({ field: 'dev_project_id', old_value: null, new_value: 'd1' }),
  W.changeTitle({ field: 'from_pitch_id', old_value: null, new_value: 'p1' })
], ['Some new field set to x', 'Other new thing a → b', 'Joined a development', 'Made from a won pitch']);
check('changeTitle: no line ever shows a raw camelCase or snake_case name',
  ['mlsId', 'de_stage', 'exclusiveOn', 'estListingOn', 'acceptedOfferOn', 'boardApprovedOn', 'asana_gid', 'kind', 'asana_project_gid', 'suggestedAgentIds',
   'closePrice', 'listingUrl', 'mapsUrl', 'driveLink', 'levels', 'contractOn', 'exclusiveExpiresOn', 'offMarketOn', 'milestone_hints']
    .map(f => W.changeTitle({ field: f, old_value: null, new_value: f === 'suggestedAgentIds' ? [] : '2026-05-27', source: 'Asana' }))
    .filter(t => /[a-z][A-Z]|_/.test(t)), []);
check('W.fieldLabel: one label map', [W.fieldLabel('mlsId'), W.fieldLabel('sqft'), W.fieldLabel('exclusiveOn'), W.fieldLabel('fooBarBaz')],
  ['MLS number', 'Sq ft', 'Exclusive date', 'Foo bar baz']);

/* ---------- DE's 0 sq ft / 0 baths is blank, as Match's M4 says (slice3 tune-up 2) ---------- */
check('changeTitle: DE\'s 0 sq ft and 0 baths read as blank, 0 beds is a studio', [
  W.changeTitle({ field: 'sqft', old_value: null, new_value: 0, source: 'DE' }),
  W.changeTitle({ field: 'baths', old_value: null, new_value: 0, source: 'DE' }),
  W.changeTitle({ field: 'beds', old_value: null, new_value: 0, source: 'DE' }),
  W.changeTitle({ field: 'sqft', old_value: 0, new_value: 1200, source: 'DE' })
], ['Sq ft is blank on DE', 'Baths is blank on DE', 'Beds set to 0', 'Sq ft set to 1200']);

/* ---------- DE sync status (spec §2.9) ---------- */
const now = new Date('2026-10-20T10:00:00Z');
check('never synced', W.syncHealth(null, now).state, 'never');
check('fresh', W.syncHealth({ started_at: '2026-10-20T07:00:00Z', ok: true }, now).state, 'ok');
check('over 36 h', W.syncHealth({ started_at: '2026-10-18T21:00:00Z', ok: true }, now).state, 'amber');
const red = W.syncHealth({ started_at: '2026-10-20T07:00:00Z', ok: false, errors: [{ what: 'aborted', detail: 'DE used a status the workspace doesn\'t know: "Withdrawn".' }] }, now);
check('failed run in plain words', [red.state, /Withdrawn/.test(red.why)], ['red', true]);
const NOTES = [{ what: 'development in another town', detail: 'a note' }, { what: 'conflict', detail: 'another note' }, { what: 'warning', detail: 'a small warning' }];
['aborted', 'failed', 'run', 'no plan', 'partial', 'sheet'].forEach(what => {
  const run = { started_at: '2026-10-20T07:00:00Z', ok: false, errors: NOTES.concat([{ what, detail: 'the real reason' }]) };
  check('failed run (' + what + '): the real reason is shown, whatever notes came before it', [W.syncHealth(run, now).why, W.asanaHealth(run, now).why, W.syncedAgo(null, run, now).why, run.errors.length], ['the real reason', 'the real reason', 'the real reason', 4]);
});
check('failed run, stored before today: its warning rather than a note', W.asanaHealth({ started_at: '2026-10-20T07:00:00Z', ok: false, errors: NOTES }, now).why, 'a small warning');
check('failed run with no reason stored', W.asanaHealth({ started_at: '2026-10-20T07:00:00Z', ok: false, errors: null }, now).why, 'No reason was recorded.');

/* ---------- local dates ---------- */
check('a 9:30 pm change stays on its own day', W.day('2026-10-13T01:30:00Z'), '2026-10-12');
check('a plain date is left alone', W.day('2026-10-13'), '2026-10-13');
check('no date, no NaN', W.fmtDay(null), '');
{ // a device on Denver time (Matt's PC): a showing still reads on New York's clock and says so; when something synced stays on the reader's own
  const was = process.env.TZ, ev = (starts_at, o) => W.apptOf(Object.assign({ starts_at, market: 'NYC' }, o));
  process.env.TZ = 'America/Denver';
  check('the test really is on Denver time', new Date('2026-12-29T22:30:00Z').getHours(), 15);
  check('a showing, on a Denver device: 5:30 PM ET, not 3:30', ev('2026-12-29T22:30:00Z'), { day: '2026-12-29', at: '5:30 PM ET' });
  check('its day is New York\'s too, past midnight there and with no market known', ev('2026-12-30T05:15:00Z', { market: null }), { day: '2026-12-30', at: '12:15 AM ET' });
  check('summer time as well', ev('2026-07-01T14:00:00Z', { market: 'NJ' }), { day: '2026-07-01', at: '10:00 AM ET' });
  check('an all-day showing: its day and no time', ev('2026-12-29T05:00:00Z', { all_day: true, market: 'FL' }), { day: '2026-12-29', at: '' });
  check('a sync time stays on the reader\'s own clock', W.fmtWhen('2026-12-29T22:30:00Z'), 'Tue, Dec 29, 3:30 PM');
  process.env.TZ = was;
}
check('today is New York\'s date', W.today(new Date('2026-10-21T02:00:00Z')), '2026-10-20');
check('Monday of a week', W.mondayOf('2026-10-21'), '2026-10-19');

/* ---------- odd rows ---------- */
const odd = W.buildJobs({ properties: [
  { id: 'q1', slug: 'x', label: 'Hudson Yards Penthouse', stage: 'Live', core: {}, market: 'NYC' },
  { id: 'q2', slug: 'y', label: 'Library row', stage: null, core: { address: '9 Elm St' }, market: 'NJ' }
], pitches: [{ id: 'w1', slug: 'w', label: '9 Elm St', market: 'NJ', outcome: 'won', won_property_id: 'q2', pitched_on: '2026-05-01' }],
  devProjects: [], changes: [] }, TODAY);
check('no address: named by its label', odd.find(j => j.id === 'q1').name, 'Hudson Yards Penthouse');
check('won pitch whose listing has no stage still shows', odd.some(j => j.id === 'w1'), true);

/* ---------- empty database ---------- */
const none = W.buildJobs({ properties: [], pitches: [], devProjects: [], changes: [] }, TODAY);
check('empty: no jobs, sane numbers', [none.length, W.overviewStats(none)], [0, { live: 0, contract: 0, toLink: 0, total: 0, mismatches: 0 }]);
check('empty: no match groups', W.matchByJob(none, []), []);

/* ---------- a development's phase, and the listing that belongs to it (Matt, 10-29) ---------- */
const devJobs = W.buildJobs({ properties: [{ id: 'p9', slug: '619-x', label: '619 X Ave', kind: 'sale', market: 'NJ', stage: 'Prep', core: {}, dev_project_id: 'd9' }], pitches: [],
  devProjects: [{ id: 'd9', slug: 'x', label: 'X', market: 'NJ', milestones: {}, schedule: { tasks: [{ gid: 'a', name: 'Framing', section: '3. Construction', completed: false }] } }], changes: [] }, TODAY);
check('dev: the build phase goes in the hover, the stage word leads; the listing knows its development', devJobs.map(x => [x.type, x.devProjectId || null, x.phase || null, x.type === 'development' ? [x.stage, x.phaseNow] : null]),
  [['listing', 'd9', null, null], ['development', null, null, ['Not tracked yet', 'Construction: Framing']]]);

/* ---------- the agents on a development (stage 11d: who may see its leads card) ---------- */
const agentJobs = W.buildJobs({ properties: [
  { id: 'a1', slug: 'a1', label: 'A1', kind: 'sale', market: 'NJ', stage: 'Live', dev_project_id: 'dz', core: { agentIds: ['katie-cook', 'john-gasdaska'], suggestedAgentIds: ['karl-brisard'] } },
  { id: 'a2', slug: 'a2', label: 'A2', kind: 'sale', market: 'NJ', stage: 'Live', dev_project_id: 'dz', core: { agentIds: ['katie-cook'] } },
  { id: 'a3', slug: 'a3', label: 'A3', kind: 'sale', market: 'NJ', stage: 'Live', dev_project_id: 'other', core: { agentIds: ['marli-nolan'] } }], pitches: [],
  devProjects: [{ id: 'dz', slug: 'dz', label: 'DZ', market: 'NJ', milestones: {} }], changes: [] }, TODAY);
check('devAgentIds: every agent on any of its listings once, no suggested agent, none from another development', W.devAgentIds('dz', agentJobs), ['katie-cook', 'john-gasdaska']);
check('devAgentIds: a development with no listing, and no jobs at all', [W.devAgentIds('nobody', agentJobs), W.devAgentIds('dz', null)], [[], []]);
check('devAgentIds: a one-house development takes its house\'s agents (its own job carries them)', W.devAgentIds('d1', [{ type: 'development', id: 'd1', agentIds: ['katie-cook'] }]), ['katie-cook']);

/* ---------- status, units and open work (new developments, 0036) ---------- */
const nd = (o) => W.devJob(Object.assign({ id: 'dx', slug: 'dx', label: 'DX', market: 'FL', milestones: {}, folder_state: 'unlinked' }, o), TODAY);
check('isLiveDev: active, dormant, finished, archived, no status', [{ status: 'active' }, { status: 'dormant' }, { status: 'finished' }, { status: 'active', archived_at: '2026-01-01' }, {}].map(W.isLiveDev), [true, false, false, false, true]);
check('a dormant development asks for no folder', [nd({}).flags.length, nd({ status: 'dormant' }).flags.length, nd({ status: 'finished' }).flags.length], [1, 0, 0]);
check('a past day is overdue only on a development under way', [{}, { status: 'dormant' }, { status: 'finished' }, { archived_at: '2026-10-01' }].map(x => (nd(Object.assign({ overview: { open: [{ on: '2020-01-02', label: 'Permits' }] } }, x)).next || {}).overdue || null), [true, null, null, null]);
check('a past day is never what is next on a paused development: the next one still ahead is, and nothing when there is none', [[{ on: '2020-01-02', label: 'Permits' }, { on: '2099-03-15', label: 'Roof' }], [{ on: '2020-01-02', label: 'Permits' }]].map(o => (nd({ status: 'dormant', overview: { open: o } }).next || {}).label || null), ['Roof', null]);
check('status on the job', [nd({}).status, nd({ status: 'dormant' }).status], ['active', 'dormant']);
check('next: the earliest open work item first', nd({ overview: { open: [{ label: 'Pour slab', on: '2026-01-02' }] }, next_milestone: { key: 'tco', dueOn: '2027-01-01' } }).next,
  { key: null, label: 'Pour slab', on: '2026-01-02', overdue: true });
check('next: an in-progress or turned-down entry is no planned date', nd({ milestones: { permits: { done: false, inProgress: true, seen: '2026-01-01' }, tco: { done: false, off: true, on: '2026-02-01' } } }).next, null);
check('a turned-down entry is not done', nd({ milestones: { closedOut: { done: true, off: true, on: '2026-02-01' } } }).ticks, []);
check('units and town from overview and facts', [nd({ overview: { units: { total: 8, left: 8 } }, facts: { town: 'Delray Beach', completion: 'Q4 2027' } }).units, nd({ facts: { town: 'Delray Beach' } }).place, nd({ facts: { completion: 'Q4 2027' } }).completion],
  [{ total: 8, left: 8 }, 'Delray Beach', 'Q4 2027']);
check('a finished development is Done', nd({ status: 'finished', milestones: { closedOut: { done: true, on: '2026-08-01' } } }).stage, 'Done');

/* ---------- the Match page (S10) ---------- */
const mg = W.matchByJob(jobs, [{ name: 'Alexandra Lynch', text: 'Alexandra Lynch is in Asana People but not on the roster.' }]);
check('match: one group per job, the most errors first, roster last', mg.map(g => [g.kind, g.job || null, g.items.length]),
  mg.filter(g => g.kind === 'job').map(g => ['job', g.job, g.items.length]).sort((a, b) => b[2] - a[2] || (a[1].toLowerCase() < b[1].toLowerCase() ? -1 : 1)).concat([['roster', null, 1]]));
const mg100 = mg.find(g => g.job === '100 Example St 4A');
check('match: a line says where to fix it and who Asana names', mg100.items.find(i => i.key === 'M3'), { job: '100 Example St 4A', href: 'job/?listing=100-example-st-residence-4a', id: 'p1', table: 'properties',
  code: 'M3', key: 'M3', text: 'Asana says $4,750,000; DE says $4,500,000.', since: '2026-10-13', asanaUrl: 'https://app.asana.com/0/1/1201', paste: null, fixAt: 'Asana', who: ['Elyse Gutman'], toMatt: false });
check('match: a job lists everyone its lines name, once', mg100.who.includes('Elyse Gutman') && new Set(mg100.who).size === mg100.who.length, true);
check('match: M7 carries the link to paste', mg100.items.find(i => i.code === 'M7').paste, 'https://drive.google.com/x');
check('match: development lines point at dev_projects', mg.find(g => g.table === 'dev_projects').items[0].table, 'dev_projects');
{
  const toM = (id, key, toMatt, who) => ({ id, name: 'Job ' + id, href: 'job/?listing=' + id, type: 'listing', asanaUrl: null,
    match: [{ code: key, key, text: 't', values: {}, fixAt: 'Asana', who, toMatt, help: 'nyc-unit' }] });
  const only = W.matchByJob([toM('a', 'M30', true, ['Matt'])], []);
  check('match: a line to Matt carries help and toMatt; a job with only that line has an empty header who', [only[0].who, only[0].items[0].help, only[0].items[0].toMatt], [[], 'nyc-unit', true]);
  const both = W.matchByJob([Object.assign(toM('b', 'M30', true, ['Matt']), { match: toM('b', 'M30', true, ['Matt']).match.concat([{ code: 'M3', key: 'M3', text: 't', fixAt: 'Asana', who: ['Ann'] }]) })], []);
  check('match: with an M3 line beside it the header names only that line\'s agents', [both[0].who, both[0].items.map(i => [i.key, i.toMatt, i.help])], [['Ann'], [['M30', true, 'nyc-unit'], ['M3', false, undefined]]]);
}
check('match: roster drift', mg[mg.length - 1].items.map(i => i.text), ['Alexandra Lynch is in Asana People but not on the roster.']);

/* a job's errors appear once, under the job, however many people they name (Matt, 10-29) */
const m6job = (id, who, values) => ({ id, name: 'Job ' + id, href: 'job/?listing=' + id, type: 'listing', asanaUrl: null,
  match: [{ code: 'M6', key: 'M6', text: 'No Drive folder is linked, and the job is Live.', values, fixAt: 'Drive', who }] });
const mg6 = W.matchByJob([m6job('a', ['Ann'], { folder: null, stage: 'Live' }), m6job('b', ['Ann', 'Ben'], { folder: null, stage: 'Live' })], []);
check('match: a line naming two people shows once', mg6.map(g => [g.job, g.items.length, g.items[0].who]), [['Job a', 1, ['Ann']], ['Job b', 1, ['Ann', 'Ben']]]);

/* ---------- Asana sync status (6 h) ---------- */
check('asana: never', W.asanaHealth(null, now).text, 'Asana hasn\'t synced yet');
check('asana: fresh', W.asanaHealth({ started_at: '2026-10-20T06:00:00Z', ok: true }, now).state, 'ok');
check('asana: 6 h 1 min is late', W.asanaHealth({ started_at: '2026-10-20T03:59:00Z', ok: true }, now).state, 'amber');
check('asana: says when', /^Asana last synced/.test(W.asanaHealth({ started_at: '2026-10-20T06:00:00Z', ok: true }, now).text), true);
/* ---------- "Synced N min ago" (the header, every page) ---------- */
const evOk = at => ({ kind: 'asana-events', checked_at: at, ok: true, detail: null });
const ago = (min) => new Date(now.getTime() - min * 60e3).toISOString();
check('synced: just now', W.syncedAgo(evOk(ago(0.3)), null, now).text, 'Synced just now');
const four = W.syncedAgo(evOk(ago(4)), null, now);
check('synced: 4 min ago', [four.text, four.state], ['Synced 4 min ago', 'ok']);
check('synced: hours', W.syncedAgo(evOk(ago(125)), { started_at: ago(130), ok: true }, now).text, 'Synced 2 h ago');
check('synced: past a day names the day', /^Synced on [A-Z][a-z]{2}, [A-Z][a-z]{2} \d+$/.test(W.syncedAgo(null, { started_at: ago(3000), ok: true }, now).text), true);
check('synced: the events check wins when it is newer', W.syncedAgo(evOk(ago(2)), { started_at: ago(30), ok: true }, now).text, 'Synced 2 min ago');
check('synced: the 30-minute read wins when the events check is older', W.syncedAgo(evOk(ago(9)), { started_at: ago(3), ok: true }, now).text, 'Synced 3 min ago');
check('synced: a feed that was started again is said, and stays green', (h => [h.state, h.text, h.why])(W.syncedAgo({ checked_at: ago(2), ok: true, detail: "0 tasks changed; Asana's change feed had stopped for NYC and was started again" }, null, now)), ['ok', 'Synced 2 min ago', "Asana's change feed had stopped for NYC and was started again."]);
check('synced: an ordinary good check says nothing more', W.syncedAgo({ checked_at: ago(2), ok: true, detail: '1 task changed' }, null, now).why, null);
const late = W.syncedAgo(evOk(ago(11)), { started_at: ago(400), ok: true }, now);
check('synced: amber after 10 minutes', [late.state, late.text, /Is the PC on\?/.test(late.why)], ['amber', 'Synced 11 min ago', true]);
check('synced: not amber at 10 minutes', W.syncedAgo(evOk(ago(10)), null, now).state, 'ok');
const bad = W.syncedAgo({ kind: 'asana-events', checked_at: ago(1), ok: false, detail: 'Asana could not be reached' }, { started_at: ago(30), ok: true }, now);
check('synced: red when the last check failed', [bad.state, bad.why], ['red', 'Asana could not be reached']);
const badRun = W.syncedAgo(evOk(ago(20)), { started_at: ago(5), ok: false, errors: [{ what: 'token', detail: 'Asana refused the token' }] }, now);
check('synced: red when the newest 30-minute read failed', [badRun.state, badRun.why], ['red', 'Asana refused the token']);
check('synced: a failure older than the last good check is not red', W.syncedAgo(evOk(ago(1)), { started_at: ago(5), ok: false }, now).state, 'ok');
check('synced: never', [W.syncedAgo(null, null, now).state, W.syncedAgo(null, null, now).text], ['never', 'Not synced yet']);
check('synced: a failed check with nothing good before it is red', W.syncedAgo({ checked_at: ago(1), ok: false, detail: 'x' }, null, now).state, 'red');
check('synced: no sync_state yet falls back to the old words', [W.asanaStatus(null, { started_at: '2026-10-20T06:00:00Z', ok: true }, now).synced, /^Asana last synced/.test(W.asanaStatus(null, { started_at: '2026-10-20T06:00:00Z', ok: true }, now).text)], [undefined, true]);
check('synced: with sync_state, the new words', W.asanaStatus(evOk(ago(4)), null, now).synced, true);
/* step counts stored as text are numbers before they're drawn */
const consJobs = W.buildJobs({ properties: [], pitches: [], devProjects: [{ id: 'dx', slug: 'x', label: 'X', market: 'NJ', milestones: {},
  next_milestone: { key: null }, overview: { steps: { done: '3', total: '12' } } }], changes: [] }, TODAY, {});
check('development: step counts coerced to numbers', consJobs[0].work, { done: 3, total: 12 });

/* a unit the address already names shows once (1050 Fifth Avenue, Apt. 2E; Matt 10-30) */
const unitJobs = W.buildJobs({ properties: [
  { id: 'u1', slug: 'u1', label: 'U1', stage: 'Live', core: { address: '1050 Fifth Avenue, Apt. 2E', unit: '2E' } },
  { id: 'u2', slug: 'u2', label: 'U2', stage: 'Live', core: { address: '1006 Pheasant Lane #204', unit: '204' } },
  { id: 'u3', slug: 'u3', label: 'U3', stage: 'Live', core: { address: '2 E 2nd St', unit: '2' } }], pitches: [], devProjects: [], changes: [] }, TODAY, {});
check('names: a unit inside the address shows once', unitJobs.map(j => j.name), ['1050 Fifth Avenue 2E', '1006 Pheasant Lane 204', '2 E 2nd St 2']);

/* lines with no job: DE-only listings (M2) and Asana tasks the last sync couldn't link */
const MC = require('../assets/js/match-check.js');
const loose = W.looseMatch({
  deListings: [{ de_listing_id: '9101', gvc_listed: true, property_id: null, courtesy: 'Douglas Elliman: Test Agent', raw: { listingUrl: 'https://www.elliman.com/x/9101' }, checked_at: '2026-10-19T07:00:00Z' },
    { de_listing_id: '9102', gvc_listed: true, property_id: 'p1' }, { de_listing_id: '9103', gvc_listed: true, property_id: null, ignored: true }, { de_listing_id: '9104', gvc_listed: false }],
  asanaRun: { started_at: '2026-10-20T06:00:00Z', totals: { unlinked: [{ gid: '1500', name: '7 Lone Pl', why: 'same address' }, { gid: '1501', name: '8 Ignored Pl', why: 'same address' }] } },
  ignoredGids: ['1501'] }, MC);
check('loose: one DE-only line and one unlinked task', loose.map(l => [l.fixAt, l.item.code, l.item.job]), [['Asana', 'M2', 'DE listing 9101'], ['Asana', 'Link', '7 Lone Pl']]);
check('loose: plain words and links', [loose[0].item.text, loose[0].item.deUrl, loose[1].item.text, loose[1].item.asanaUrl],
  ['On DE, not in Asana. Its agent on DE: Test Agent.', 'https://www.elliman.com/x/9101', 'Asana task not linked: another task is linked to the listing at this address.', 'https://app.asana.com/0/0/1500']);
const mgL = W.matchByJob([], [], loose);
check('loose: one Not linked group, fixed in Asana', [mgL.map(g => g.kind), mgL[0].items.map(i => i.fixAt)], [['loose'], ['Asana', 'Asana']]);
// Link by hand (tune-up A): each loose line says what it is, so the page can link it to a job or set it aside
check('loose: what a DE line links (no address kept yet: no street, no market)', loose[0].item.link, { type: 'de', id: '9101', kind: null, market: null, street: null, unit: null });
check('loose: what an Asana line links', loose[1].item.link, { type: 'asana', gid: '1500', name: '7 Lone Pl', market: null });
const looseA = W.looseMatch({
  deListings: [{ de_listing_id: '9201', kind: 'sale', gvc_listed: true, property_id: null, raw: { street: '1006 PHEASANT LN', unit: '204', state: 'NJ' } },
    { de_listing_id: '9202', kind: 'rental', gvc_listed: true, property_id: null, raw: { street: '52 E 4TH ST', unit: '10', state: 'NY' } }],
  asanaRun: { started_at: '2026-10-20T06:00:00Z', totals: { unlinked: [{ gid: '1600', name: '1006 Pheasant Ln, Wall', why: 'same address', market: 'NJ' }, { gid: '1601', name: '9 Linked Pl', why: 'same address', market: 'NJ' }] } },
  linkedGids: ['1601'] }, MC);
check('loose: a DE line with its address: street, market from the state, kind', looseA.slice(0, 2).map(l => l.item.link),
  [{ type: 'de', id: '9201', kind: 'sale', market: 'NJ', street: '1006 PHEASANT LN', unit: '204' }, { type: 'de', id: '9202', kind: 'rental', market: 'NYC', street: '52 E 4TH ST', unit: '10' }]);
check('loose: the DE address shows beside its id', looseA[0].item.job, '1006 Pheasant Ln 204 · DE listing 9201');
check('loose: an Asana line carries its market; a task linked by hand since the run is left out', looseA.slice(2).map(l => [(l.item.link || {}).gid, (l.item.link || {}).market]), [['1600', 'NJ']]);

// tune-up A1: a DE listing whose id a job already holds is left out (a hand link half saved: the job has it, the cache row doesn't)
const looseD = W.looseMatch({ deListings: [{ de_listing_id: '9301', kind: 'sale', gvc_listed: true, property_id: null }, { de_listing_id: '9302', kind: 'sale', gvc_listed: true, property_id: null }],
  linkedDeIds: ['9301'] }, MC);
check('loose: a DE listing a job already holds is left out', looseD.map(l => l.item.link.id), ['9302']);
// a development's units on DE are its units, never a line (dev-addresses.js, Matt 10-30)
const DA = require('../assets/js/dev-addresses.js');
const looseDev = W.looseMatch({ deListings: [
    { de_listing_id: '9401', kind: 'sale', gvc_listed: true, property_id: null, raw: { street: '102 SE 5th Ave', unit: '2', state: 'FL' } },
    { de_listing_id: '9402', kind: 'rental', gvc_listed: true, property_id: null, raw: { street: '298 WESTWOOD AVE.', unit: '205', state: 'NJ' } },
    { de_listing_id: '9403', kind: 'sale', gvc_listed: true, property_id: null, raw: { street: '200 E Boca Raton Rd', unit: 'B', state: 'FL' } },
    { de_listing_id: '9404', kind: 'sale', gvc_listed: true, property_id: null, raw: { street: '5801 N Ocean Blvd', unit: '204', state: 'FL' } }],
  devStreets: DA.streets() }, MC);
check('loose: DE listings at a development street are left out; others stay', looseDev.map(l => l.item.link.id), ['9404']);
check('dev addresses: Casa Avenida, Le Reve, the Opus, Westwood', DA.streets().map(s => s.slug), ['casa-avenida', 'le-reve', 'opus', 'westwood']);
// deepen M19: a DE line a job's "probably the same listing" line names says so (and keeps Link to a job / Not ours)
const looseM19 = W.looseMatch({ deListings: [{ de_listing_id: '9302', kind: 'rental', gvc_listed: true, property_id: null, raw: { street: '52 E 4TH ST', unit: '10', state: 'NY' } }],
  claims: { '9302': '52 E4, 10FL' } }, MC);
check('loose: a DE line claimed by a job\'s M19 names that job', [looseM19[0].item.text, !!looseM19[0].item.link],
  ['On DE, not in Asana. Probably the same listing as 52 E4, 10FL: see that listing\'s line.', true]);
// deepen 3b: a cached task no job links to
const looseNoJob = W.looseMatch({ asanaRun: { started_at: '2026-10-21T06:00:00Z', totals: { unlinked: [{ gid: '1700', name: '404 Park S - 6A', why: 'no job yet', market: 'NYC' }] } } }, MC);
check('loose: a task with no job yet says so', looseNoJob[0].item.text, 'Asana task not linked: no listing is linked to it yet, so check whether it should be one.');
// 0091: a Buy Side task that could be our own purchase, and a listing held by a buyer's or a tenant's task
{
  const ul = [{ gid: '21', name: null, why: 'ours or a client', market: 'NJ', at: '30 Lot Rd' }, { gid: '22', name: null, why: 'not our side', market: 'NJ', propertyId: 'p1' }, { gid: '23', name: null, why: 'not our side', market: 'NJ', propertyId: 'p2' }, { gid: '24', name: '7 Made Up Rd - House 1 (task 24)', why: 'same address', market: 'NJ', theirs: true }];
  const on = o => W.looseMatch(Object.assign({ asanaRun: { started_at: '2026-10-21T06:00:00Z', totals: { unlinked: ul } }, linkedGids: ['22', '23'], ignoredGids: ['22'], listings: [{ id: 'p1', slug: 'made-up', label: '9 Made Up Rd', asana_gid: '22', market: 'NJ' }, { id: 'p2', slug: 'x', label: 'x', asana_gid: '99' }] }, o), MC).map(l => l.item);
  const yes = on({ canAsk: true, answers: {} }), no = on({});
  check('loose: whose purchase it is, asked by our own street', [yes[0].job, yes[0].text, yes[0].own, yes[0].market, yes[0].link], ['30 Lot Rd', 'Asana has a Buy Side task at this address. Is it our own purchase, or a client\'s?', { gid: '21', done: false, look: false, said: null }, 'NJ', undefined]);
  const fin = W.looseMatch({ asanaRun: { started_at: '2026-10-21T06:00:00Z', totals: { unlinked: [{ gid: '31', name: null, why: 'ours or a client', market: 'NJ', at: '30 Lot Rd', done: true }, { gid: '32', name: null, why: 'ours or a client', market: 'NJ', at: null, done: true }, { gid: '33', name: null, why: 'ours or a client', market: 'NJ', beside: true }] } }, canAsk: true, answers: {} }, MC).map(l => [l.item.job, l.item.text, l.item.own.done]);
  check('loose: a finished purchase, by our own street or by no street at all', fin, [['30 Lot Rd', 'Asana has a finished Buy Side task at this address. Is it our own purchase, or a client\'s?', true], ['A finished purchase', 'A finished Buy Side task in Asana, asked about because it was once in TJ New Dev. Its name can hold a client\'s, so it isn\'t shown here: open it in Asana, then say. Is it our own purchase, or a client\'s?', true],
    ['A purchase', 'A Buy Side task in Asana, asked about because another task at its address was once in TJ New Dev. Its name can hold a client\'s, so it isn\'t shown here: open it in Asana, then say. Is it our own purchase, or a client\'s?', false]]);
  check('loose: only somebody who may answer is asked', no.map(i => i.key), ['side:22', 'link:24']);
  check('loose: answered, it says so', [on({ canAsk: true, answers: { 21: true } })[0].own.said, on({ canAsk: true, answers: { 21: false } })[0].own.said], [true, false]);
  check('loose: a listing held by one is said by the listing, set aside or not, and not once it is on another task', [no[0].job, no[0].href, no[0].link, /Deal Side/.test(no[0].text)], ['9 Made Up Rd', 'job/?listing=made-up', undefined, true]);
  check('loose: a known home\'s buyer\'s task can\'t be linked', no[1].link.theirs, true);
}
// tune-up B6: the chip colour of a stage
check('chipOf: each stage\'s chip', ['Live', 'In contract', 'Accepted offer', 'Sold', 'Rented', 'Prep', 'Pitch', undefined].map(W.chipOf),
  ['live', 'contract', 'contract', 'sold', 'sold', 'pre', 'pre', 'pre']);

check('asana: refused token in plain words', W.asanaHealth({ started_at: '2026-10-20T06:00:00Z', ok: false, errors: [{ what: 'token', detail: 'Asana refused the token' }] }, now).why, 'Asana refused the token');

/* ---------- beds and baths: show what is known ---------- */
const roomsOf = core => (W.buildJobs({ properties: [{ id: 'r1', slug: 'r', stage: 'Live', market: 'NYC', core: Object.assign({ address: '1 Room St' }, core) }], pitches: [], devProjects: [], changes: [] }, TODAY)[0] || {}).rooms;
check('rooms: beds and baths', roomsOf({ beds: 2, baths: 1 }), '2 bd · 1 ba');
check('rooms: baths unknown still shows the beds', roomsOf({ beds: 1 }), '1 bd');
check('rooms: beds unknown still shows the baths', roomsOf({ baths: 2 }), '2 ba');
check('rooms: a studio is 0 bd', roomsOf({ beds: 0, baths: 1 }), '0 bd · 1 ba');
check('rooms: nothing known', roomsOf({}), '');

/* ---------- the place line (neighborhood, else city) is back on listings (lost on 2026-10-22, 7169fc1) ---------- */
check('place: a listing shows its neighborhood', J('p1').place, 'Carnegie Hill');
check('place: else its city', (W.buildJobs({ properties: [{ id: 'pl', slug: 'pl', stage: 'Prep', market: 'NJ', core: { address: '3 Crosby Ln', city: 'Port Monmouth' } }], pitches: [], devProjects: [], changes: [] }, TODAY)[0] || {}).place, 'Port Monmouth');

/* ---------- D88: off-market listings are jobs on the overview and the Jobs list ---------- */
const offProps = props.concat([
  { id: 'om1', slug: '619-sample-ave', label: '619 Sample Ave', kind: 'sale', market: 'NJ', stage: 'Off market', stage_source: 'Asana', folder_state: 'unlinked',
    core: { address: '619 Sample Ave', city: 'Brielle', price: 1250000 }, asana_gid: '1301', asana: { gid: '1301', projectGid: '77', status: 'Graveyard' },
    milestones: { listedOn: { on: '2026-06-04', planned: false }, offMarketOn: { on: '2026-10-12', planned: false } } },
  { id: 'om2', slug: '8-plan-ln', label: '8 Plan Ln', kind: 'sale', market: 'NJ', stage: 'Off market', stage_source: 'Asana', folder_state: 'linked', drive_folder: 'GVC - New Jersey/8 Plan Ln',
    core: { address: '8 Plan Ln', city: 'Rumson' }, milestones: { offMarketOn: { on: '2026-09-01', planned: false } } }]);
const offChanges = changes.concat([{ id: 'oc1', property_id: 'om1', at: '2026-10-22T16:00:00Z', field: 'stage', old_value: null, new_value: 'Off market', source: 'Asana' }]);
const offJobs = W.buildJobs({ properties: offProps, pitches, devProjects: devs, changes: offChanges }, '2026-10-22');
const OJ = id => offJobs.find(j => j.id === id) || {};
check('D88 an Off market listing is a job, with its own chip', [OJ('om1').type, OJ('om1').stage, OJ('om1').chip, W.chipOf('Off market')], ['listing', 'Off market', 'off', 'off']);
check('D88 its steps: the stages it reached, then Off market (never Sold it didn\'t reach)', [OJ('om1').steps, OJ('om1').stageIdx], [['Pitch', 'Prep', 'Live', 'Off market'], 3]);
check('D88 never listed: Pitch, Prep, Off market', OJ('om2').steps, ['Pitch', 'Prep', 'Off market']);
check('D88 its off-market date shows with the deal dates', OJ('om1').dates.map(d => [d.label, d.on]), [['Listed', '2026-06-04'], ['Off market', '2026-10-12']]);
check('D88 timeline: the Off market bar is its own kind, not Sold, and starts on Asana\'s off-market date', OJ('om1').bars, [{ s: 'off', from: '2026-10-12', to: null }]);
/* the stage track dates a stage by Asana's deal date when there is one, not the day the workspace first logged the move */
check('stage track: Off market on Asana\'s offMarketOn (Oct 12), not the day the job arrived (Oct 22)', OJ('om1').done['Off market'], '2026-10-12');
check('stage track: a stage reached only in Asana (Listed Jun 4) still gets its date', OJ('om1').done.Live, '2026-06-04');
check('stage track: Off market from Asana without any logged move', OJ('om2').done, { 'Off market': '2026-09-01' });
{
  const ms = { listedOn: { on: '2026-05-02', planned: false }, contractOn: { on: '2026-09-30', planned: false }, closedOn: { on: '2026-12-01', planned: true } };
  const mv = [['2026-10-01T15:00:00Z', 'Live'], ['2026-10-05T15:00:00Z', 'In contract']].map((m, i) => ({ id: 'mv' + i, property_id: 'ms1', at: m[0], field: 'stage', new_value: m[1] }));
  const j = W.buildJobs({ properties: [{ id: 'ms1', slug: 'ms1', kind: 'sale', market: 'NJ', stage: 'In contract', core: { address: '5 Date Rd' }, milestones: ms }], pitches: [], devProjects: [], changes: mv }, TODAY)[0];
  check('stage track: Live on listedOn and In contract on contractOn, earlier than the logged moves', [j.done.Live, j.done['In contract']], ['2026-05-02', '2026-09-30']);
  check('stage track: a planned closing is not a done Sold date', j.done.Sold, undefined);
  check('timeline bars start on the same Asana dates', j.bars.map(b => [b.s, b.from, b.to]), [['live', '2026-05-02', '2026-09-30'], ['contract', '2026-09-30', null]]);
  const k = W.buildJobs({ properties: [{ id: 'ms1', slug: 'ms1', kind: 'sale', market: 'NJ', stage: 'In contract', core: { address: '5 Date Rd' }, milestones: { contractOn: { on: '2026-04-01', planned: false } } }], pitches: [], devProjects: [], changes: mv }, TODAY)[0];
  check('timeline bars never run backwards when an Asana date is before the previous move', k.bars.map(b => [b.s, b.from, b.to]), [['live', '2026-10-01', '2026-10-01'], ['contract', '2026-10-01', null]]);
}
{
  /* one list of the stages that should be on Elliman: the sync badge goes red and the "Match DE" flag is raised for the same stages (an accepted offer is still a live listing) */
  const deOf = stage => { const j = W.buildJobs({ properties: [{ id: 'de-' + stage, slug: 'de-' + stage, kind: 'sale', market: 'NJ', stage, core: { address: '9 Match Ln' }, folder_state: 'linked' }], pitches: [], devProjects: [], changes: [] }, TODAY, { archived: true })[0]; return [j.sync.filter(s => s.src === 'DE')[0].ok, j.flags.some(f => f.k === 'de')]; };
  check('no Elliman link: the badge is red exactly where the Match DE flag is raised',
    ['Prep', 'Live', 'Accepted offer', 'In contract', 'Sold', 'Rented', 'Off market', 'Archived'].map(deOf),
    [[null, false], [false, true], [false, true], [false, true], [false, true], [false, true], [null, false], [null, false]]);
}
check('D88 flags: no folder asks for one; no "Match DE" for an off-market job', [OJ('om1').flags.map(f => f.k), OJ('om2').flags.map(f => f.k)], [['link'], []]);
const offStats = W.overviewStats(offJobs), baseStats = W.overviewStats(W.buildJobs({ properties: props, pitches, devProjects: devs, changes }, '2026-10-22'));
check('D88 overview counts: not live, not in contract; counted in the total and To link',
  [offStats.live - baseStats.live, offStats.contract - baseStats.contract, offStats.total - baseStats.total, offStats.toLink - baseStats.toLink], [0, 0, 2, 1]);
check('D88 no "Archive the job?" task for an off-market job (Matt archives it when he chooses)', W.taskFlags(offJobs).filter(t => /619 Sample|8 Plan/.test(t.job) && t.kind === 'archive').length, 0);
check('a stage taken away never reads "moved to null"', W.changeTitle({ field: 'stage', old_value: 'Prep', new_value: null }), 'Stage cleared');
check('D88 a stage change to Off market reads plainly', W.changeTitle({ field: 'stage', new_value: 'Off market' }), 'Stage moved to Off market');
check('D88 recent changes colour it as off market', W.recentChanges(offChanges, offJobs, 1)[0].kind, 'off');
check('recent changes skip Asana milestone suggestions', W.recentChanges([{ at: '2026-10-28T09:00:00Z', field: 'milestone_hints', dev_project_id: devs[0].id, note: '3 milestones suggested from Asana' }].concat(changes), W.buildJobs({ properties: props, pitches, devProjects: devs, changes }, '2026-10-22'), 20).some(r => /suggested from Asana/.test(r.title)), false);

/* Slice 4 (S21): buildJobs reads the pieces' records and says what is stale */
{
  const SJ = require('../assets/js/sheet-job.js');
  const sp = (id, over) => Object.assign({ id, slug: id, label: id, kind: 'sale', market: 'NYC', stage: 'Live', folder_state: 'linked', drive_folder: 'x',
    core: { address: id + ' Stale St', price: 2100000, propertyType: 'Co-op', agentIds: ['katie-cook'] } }, over || {});
  const sStale = sp('s1'), sFresh = sp('s2'), sNone = sp('s3', { scan: { pieces: { showsheet: [{ name: 'Showsheet old.pdf', modified: '2026-09-01T10:00:00.000Z' }] } } });
  const bfOf = row => SJ.builtFrom({}, row, {});
  const was = bfOf(sStale); was.facts.price = 2250000;
  const documents = [
    { property_id: 's1', tool: 'showsheet', built_from: was, output: { name: 'a.pdf' } },
    { property_id: 's2', tool: 'showsheet', built_from: bfOf(sFresh), output: { name: 'b.pdf' } },
    { property_id: 's3', tool: 'brochure', built_from: { facts: { price: 1 } }, output: null }
  ];
  const SJobs = W.buildJobs({ properties: [sStale, sFresh, sNone], pitches, devProjects: devs, changes: [], documents }, TODAY);
  const SJ_ = id => SJobs.find(j => j.id === id) || {};
  check('S21 stale: a changed price', SJ_('s1').stale, ['price']);
  check('S21 stale: as built is fresh', SJ_('s2').stale, []);
  check('S21 stale: a file made before the workspace kept track, or another tool\'s record, is never stale', SJ_('s3').stale, []);
  check('S21 stale: pitches and developments carry an empty list', SJobs.filter(j => j.type !== 'listing' && j.type !== 'rental').map(j => j.stale), SJobs.filter(j => j.type !== 'listing' && j.type !== 'rental').map(() => []));
  check('S21 stale: no documents read at all is fine', W.buildJobs({ properties: [sStale] }, TODAY)[0].stale, []);
  const noisy = W.buildJobs({ properties: [sStale], documents: [{ property_id: 's1', tool: 'showsheet', built_from: 'junk' }, null] }, TODAY)[0];
  check('S21 stale: a junk record never throws', Array.isArray(noisy.stale), true);
}

/* Slice 5: every piece counts, a pitch's too */
{
  const SJ = require('../assets/js/sheet-job.js'), PJ = require('../assets/js/piece-job.js');
  const sp = (id, over) => Object.assign({ id, slug: id, label: id, kind: 'sale', market: 'NJ', stage: 'Live', folder_state: 'linked', drive_folder: 'x',
    core: { address: id + ' Piece St', price: 900000, agentIds: ['katie-cook'] } }, over || {});
  const a = sp('t1'), b = sp('t2');
  const bro = PJ.builtFrom('brochure', {}, a, { via: 'helper' }); bro.facts.price = 950000;
  const card = PJ.builtFrom('postcard-listed', {}, a, { via: 'helper' }); card.facts.price = 950000;
  const fresh = PJ.builtFrom('brochure', {}, b, { via: 'helper' });
  const q = { id: 'q9', slug: 'q9', label: '9 Pitch Ln', market: 'NJ', outcome: 'open', pitched_on: '2026-10-01', core: { address: '9 Pitch Ln', comps: [{ address: '1 Comp Rd' }] } };
  const mapBf = PJ.builtFrom('pitch-map', {}, { core: { address: '9 Pitch Ln', comps: [] } }, {});
  const documents = [
    { property_id: 't1', tool: 'brochure', built_from: bro, output: { name: 'b.pdf' } },
    { property_id: 't1', tool: 'postcard-listed', built_from: card, output: { name: 'p.pdf' } },
    { property_id: 't1', tool: 'showsheet', built_from: SJ.builtFrom({}, a, {}), output: { name: 's.pdf' } },
    { property_id: 't2', tool: 'brochure', built_from: fresh, output: { name: 'c.pdf' } },
    { pitch_id: 'q9', property_id: null, tool: 'pitch-map', built_from: mapBf, output: { name: 'm.png' } }
  ];
  const jobs = W.buildJobs({ properties: [a, b], pitches: [q], documents, changes: [] }, TODAY);
  const J_ = id => jobs.find(j => j.id === id) || {};
  check('Slice 5 stale: every stale piece of a listing, once each word', [J_('t1').stale, J_('t1').stalePieces.map(x => x.tool)], [['price'], ['brochure', 'postcard-listed']]);
  check('Slice 5 stale: a piece made as the job is now is fresh', [J_('t2').stale, J_('t2').stalePieces], [[], []]);
  check('Slice 5 stale: a pitch\'s map goes stale when its comps change', [J_('q9').stale, J_('q9').stalePieces.map(x => [x.tool, x.label])], [['mapped addresses'], [['pitch-map', 'Map']]]);
  check('Slice 5 stale: a pitch piece never lands on a listing', J_('t2').stalePieces.length, 0);
}

/* Slice 6: the flyer and the sign count on the overview */
{
  const PJ = require('../assets/js/piece-job.js');
  const r = { id: 'u1', slug: 'u1', label: 'u1', kind: 'sale', market: 'NJ', stage: 'Live', folder_state: 'linked', drive_folder: 'x',
    core: { address: '1 Sign St', price: 900000, agentIds: ['katie-cook'] }, de: { listingUrl: 'https://www.elliman.com/x/9' } };
  const sign = PJ.builtFrom('signage', {}, r, {}); sign.listingUrl = 'https://www.elliman.com/old';
  const jobs = W.buildJobs({ properties: [r], documents: [{ property_id: 'u1', tool: 'signage', built_from: sign, output: { name: 's.pdf' } }], changes: [] }, TODAY);
  check('Slice 6 stale: the sign\'s link moved', [jobs[0].stale, jobs[0].stalePieces.map(x => x.label)], [['listing link'], ['Signage']]);
}

/* Slice 6 final review: the overview counts only pieces the Kit offers */
{
  const PJ = require('../assets/js/piece-job.js');
  const mk = (id, over) => Object.assign({ id, slug: id, label: id, kind: 'sale', market: 'NYC', stage: 'Live', folder_state: 'linked', drive_folder: 'x',
    core: { address: id, price: 1, agentIds: ['katie-cook'] }, de: { listingUrl: 'https://www.elliman.com/x/9' } }, over || {});
  const a = mk('n1'), b = mk('r1', { kind: 'rental', market: 'NJ' });
  const old = t => { const bf = PJ.builtFrom(t, {}, a, {}); bf.listingUrl = 'https://www.elliman.com/old'; bf.facts.price = 5; return bf; };
  const jobs = W.buildJobs({ properties: [a, b], changes: [], documents: [
    { property_id: 'r1', tool: 'seller', built_from: old('seller'), output: {} },
    { property_id: 'n1', tool: 'signage', built_from: old('signage'), output: {} },
    { property_id: 'r1', tool: 'postcard-listed', built_from: old('postcard-listed'), output: {} },
    { property_id: 'r1', tool: 'signage', built_from: old('signage'), output: {} }] }, TODAY);
  check('overview: no sign judged in New York, no postcard or sign for a rental', jobs.map(j => j.stalePieces.length), [0, 0]);
}

/* ---------- a job's social posts ---------- */
{
  const ps = W.postsOf([
    { gid: 'a', completed_at: '2026-10-01T15:00:00Z', due_on: '2026-10-01', fields: {} },
    { gid: 'b', completed_at: null, due_on: '2026-11-02', fields: { stage: 'Production' } },
    { gid: 'c', completed_at: '2026-10-08T15:00:00Z', due_on: '2026-10-05', fields: {} },
    { gid: 'd', completed_at: null, due_on: '2026-09-01', fields: { stage: 'Did Not Post' } },
    { gid: 'e', completed_at: null, due_on: null }]);
  check('posts: posted newest first (by the day it was done)', ps.posted.map(r => r.gid), ['c', 'a']);
  check('posts: coming, Did Not Post left out, undated last', ps.coming.map(r => r.gid), ['b', 'e']);
  check('posts: none', W.postsOf(null), { posted: [], coming: [] });
}

/* a rental's stages in lease words, shown only (overhaul 6) */
check('rental words', [W.stageWord('In contract', 'rental'), W.stageWord('Accepted offer', 'rental'), W.stageWord('In contract', 'sale'), W.stageWord('Live', 'rental')],
  ['Lease signed', 'Application accepted', 'In contract', 'Live']);
/* R3: why a listing is off the market, read from Asana's status (never stored); only a caller that passes `asana` gets the reason */
check('offReason: Graveyard is lost, Listing Removed withdrawn, TOTM paused, whatever the case or the emoji in front',
  [W.offReason({ status: 'Graveyard' }), W.offReason({ status: '🪦 graveyard' }), W.offReason({ status: 'Listing Removed' }), W.offReason({ status: 'TOTM' }), W.offReason({ status: 'totm', section: '🪦 Graveyard' })],
  ['lost', 'lost', 'withdrawn', 'paused', 'paused']);
check('offReason: with no status a Graveyard section is lost; any other section, another status, or nothing at all is null',
  [W.offReason({ section: '🪦 Graveyard' }), W.offReason({ status: '', section: 'Graveyard' }), W.offReason({ section: 'Active' }), W.offReason({ status: 'Active', section: 'Graveyard' }), W.offReason({}), W.offReason(null), W.offReason(undefined)],
  ['lost', 'lost', null, null, null, null, null]);
/* R3b: the word the workspace stored wins while it exists; Asana's status is used only when there is none */
check('offReason: a stored word wins over every Asana status, while the section is the Graveyard (the status reads Graveyard after a move made here)',
  [W.offReason({ offWhy: 'withdrawn', status: 'Graveyard', section: '🪦 Graveyard' }), W.offReason({ offWhy: 'paused', status: 'Graveyard', section: '🪦 Graveyard' }), W.offReason({ offWhy: 'lost', status: 'Graveyard', section: 'Graveyard' }),
    W.offReason({ offWhy: 'paused', section: '🪦 Graveyard' }), W.offReason({ offWhy: 'withdrawn', status: 'Listing Removed', section: '🪦 Graveyard' })],
  ['withdrawn', 'paused', 'lost', 'paused', 'withdrawn']);
check('offReason: Asana\'s TOTM on a Graveyard task beats a stored word (a person set it by hand in Asana); the stored word wins over every other status',
  [W.offReason({ offWhy: 'lost', status: 'TOTM', section: '🪦 Graveyard' }), W.offReason({ offWhy: 'withdrawn', status: 'totm', section: 'Graveyard' }), W.offReason({ offWhy: 'withdrawn', status: 'Listing Removed', section: 'Graveyard' }), W.offReason({ offWhy: 'paused', status: 'Graveyard', section: 'Graveyard' }), W.offReason({ offWhy: 'lost', status: 'TOTM', section: 'Active' })],
  ['paused', 'paused', 'withdrawn', 'paused', 'paused']);
check('offReason: a stored word is ignored when the section is not the Graveyard, when it is none of the three words, or is not text; every old case reads as before',
  [W.offReason({ offWhy: 'withdrawn', status: 'Active', section: '🟢 Active' }), W.offReason({ offWhy: 'withdrawn', status: 'Graveyard' }), W.offReason({ offWhy: 'sold', status: 'TOTM', section: 'Graveyard' }), W.offReason({ offWhy: 'Lost', status: 'Listing Removed', section: 'Graveyard' }),
    W.offReason({ offWhy: ['lost'], status: 'TOTM', section: 'Graveyard' }), W.offReason({ offWhy: null, status: 'TOTM', section: 'Graveyard' }), W.offReason({ offWhy: 'lost', section: 'Active' })],
  [null, 'lost', 'paused', 'withdrawn', 'paused', 'paused', null]);
/* R3c: the stage a listing left, kept beside the reason: Prep or Live, only while the section is the Graveyard */
check('offFrom: Prep or Live while the section is the Graveyard (any spelling of it); every other value, a missing section, another section or no asana gives null',
  [W.offFrom({ offFrom: 'Prep', section: '🪦 Graveyard' }), W.offFrom({ offFrom: 'Live', section: 'Graveyard' }), W.offFrom({ offFrom: 'Live', status: 'Graveyard', section: 'graveyard' }),
    W.offFrom({ offFrom: 'Live' }), W.offFrom({ offFrom: 'Live', section: '🟢 Active' }), W.offFrom({ offFrom: 'Off market', section: 'Graveyard' }), W.offFrom({ offFrom: 'live', section: 'Graveyard' }), W.offFrom({ offFrom: ['Live'], section: 'Graveyard' }),
    W.offFrom({ offFrom: null, section: 'Graveyard' }), W.offFrom({ section: 'Graveyard' }), W.offFrom({}), W.offFrom(null), W.offFrom(undefined)],
  ['Prep', 'Live', 'Live', null, null, null, null, null, null, null, null, null, null]);
check('offFrom: offReason is unchanged by it (a stored offFrom changes no reason)', [W.offReason({ offFrom: 'Live', section: '🪦 Graveyard' }), W.offReason({ offWhy: 'paused', offFrom: 'Prep', status: 'Graveyard', section: '🪦 Graveyard' })], ['lost', 'paused']);
check('stageWord with the stored word: Off market says it, whatever Asana\'s status reads; another stage never does',
  [W.stageWord('Off market', 'sale', { offWhy: 'withdrawn', status: 'Graveyard', section: '🪦 Graveyard' }), W.stageWord('Off market', 'rental', { offWhy: 'paused', status: 'Graveyard', section: '🪦 Graveyard' }), W.stageWord('Live', 'sale', { offWhy: 'lost', status: 'Active', section: '🟢 Active' })],
  ['Off market · withdrawn', 'Off market · for now', 'Live']);
check('stageWord with the asana object: Off market says why',
  [W.stageWord('Off market', 'sale', { status: 'Graveyard' }), W.stageWord('Off market', 'sale', { status: 'Listing Removed' }), W.stageWord('Off market', 'rental', { status: 'TOTM' })],
  ['Off market · lost', 'Off market · withdrawn', 'Off market · for now']);
check('stageWord with the asana object: no reason known, or another stage, is the plain word (a rental keeps its lease words)',
  [W.stageWord('Off market', 'sale', { status: 'Active' }), W.stageWord('Off market', 'sale', {}), W.stageWord('Live', 'sale', { status: 'Graveyard' }), W.stageWord('In contract', 'rental', { status: 'TOTM' })],
  ['Off market', 'Off market', 'Live', 'Lease signed']);
check('stageWord without the third argument is as before', [W.stageWord('Off market', 'sale'), W.stageWord('Off market'), W.stageWord('Off market', 'sale', null)], ['Off market', 'Off market', 'Off market']);
check('a rental in contract shows Lease signed on the lists', W.buildJobs({ properties: [{ id: 'r1', slug: 'r', label: 'R', kind: 'rental', market: 'NJ', stage: 'In contract', core: {} }], pitches: [], devProjects: [], changes: [] }, TODAY)[0].phase, 'Lease signed');

/* a development that is one house (D141): its house listing folds into it */
const oneHouse = W.buildJobs({ properties: [{ id: 'h1', slug: '366-n-3rd-st', label: '366 N 3rd St', kind: 'sale', market: 'NJ', stage: 'Prep', dev_project_id: 'd1',
    core: { address: '366 N 3rd St', city: 'Surf City', price: 3500000, agentIds: ['agent-x'] }, match: { list: [{ code: 'M6', key: 'M6', text: 'No folder.' }], dismissed: {} } }],
  pitches: [], devProjects: [{ id: 'd1', slug: '366-north-3rd-street', label: '366 North 3rd Street', market: 'NJ', milestones: {}, house_listing_id: 'h1' }], changes: [] }, TODAY);
check('one house: one job, the development', oneHouse.map(j => [j.type, j.name]), [['development', '366 North 3rd Street']]);
check('one house: the house brings its price, agents and errors', [oneHouse[0].price, oneHouse[0].agentIds, oneHouse[0].mismatches, oneHouse[0].house.slug], ['$3,500,000', ['agent-x'], 1, '366-n-3rd-st']);
check('one house: its error line stays on the listing row', W.matchByJob(oneHouse, []).map(g => g.items.map(i => [i.job, i.table, i.id])), [[['366 North 3rd Street', 'properties', 'h1']]]);
check('a house with no mark stays its own job', W.buildJobs({ properties: [{ id: 'h2', slug: 'x', label: 'X', kind: 'sale', market: 'NJ', stage: 'Prep', dev_project_id: 'd2', core: { address: '12 Sample Ave' } }],
  pitches: [], devProjects: [{ id: 'd2', slug: '12-sample', label: '12 Sample', market: 'NJ', milestones: {} }], changes: [] }, TODAY).length, 2);
check('a one-house development that is a possible return keeps its house as its own job (the lists leave the development out, not the house)', W.buildJobs({ properties: [{ id: 'h3', slug: 'y', label: 'Y', kind: 'sale', market: 'NJ', stage: 'Live', dev_project_id: 'd3', core: { address: '1 Shore Rd' } }],
  pitches: [], devProjects: [{ id: 'd3', slug: '1-shore', label: '1 Shore', market: 'NJ', status: 'dormant', milestones: {}, house_listing_id: 'h3' }], changes: [] }, TODAY).map(j => j.type).sort(), ['development', 'listing']);

/* ---------- a new development's homes (D169): folded while the task is in TJ New Dev, a listing of its own from then on ---------- */
{
  const DEVS = { union: { id: 'dU', slug: '304-union-ln', label: '304 Union Ln', market: 'NJ', house_listing_id: 'u1', milestones: {} },
    brad: { id: 'dB', slug: '619-bradley', label: '619 Bradley', market: 'NJ', house_listing_id: 'b1', milestones: {} } };
  const row = (id, dev, unit, stage, over) => Object.assign({ id, slug: id, label: (dev === 'dU' ? '304 Union Ln' : '619 Bradley Ave') + (unit ? ' - ' + unit : ''), kind: 'sale', side: 'list', market: 'NJ', stage, dev_project_id: dev,
    asana_gid: '77' + id.replace(/\D/g, ''), asana: { section: '🏗️TJ New Dev' }, core: { address: dev === 'dU' ? '304 Union Ln' : '619 Bradley Ave', unit: unit || '' } }, over);
  const build = (props, devs, opts, more) => W.buildJobs(Object.assign({ properties: props, pitches: [], devProjects: devs, changes: [] }, more), TODAY, opts);
  const say = js => js.map(j => j.type === 'development' ? 'dev' + (j.homesListed ? ':listed' : '') + ((j.homes || []).length ? '(' + j.homes.map(h => h.n).join(',') + ')' : '') : j.id + (j.ownListing ? ':own' : ''));
  const one = (stage, section, dev) => say(build([row('b1', 'dB', '', stage, { asana: section === undefined ? {} : { section } })], [Object.assign({}, DEVS.brad, dev)], { archived: true }));

  check('a home in TJ New Dev folds; its section not known, it folds too', [one('Prep', '🏗️TJ New Dev'), one('Prep', undefined)], [['dev(1)'], ['dev(1)']]);
  check('the section may come as a column of its own', say(build([row('b1', 'dB', '', 'Prep', { asana: undefined, asana_section: 'In Prep to List' })], [DEVS.brad])), ['b1:own', 'dev:listed']);
  check('from In Prep to List on it is a listing, whatever its stage', ['Prep', 'Live', 'Accepted offer', 'In contract', 'Sold', 'Rented'].map(s => one(s, 'In Prep to List')), Array(6).fill(['b1:own', 'dev:listed']));
  check('only a Prep row folds: a stage past it is a listing even in TJ New Dev', one('Live', '🏗️TJ New Dev'), ['b1:own', 'dev:listed']);
  check('an Off market home leaves its development on the board: the house is still being built', one('Off market', 'Graveyard'), ['b1:own', 'dev']);
  check('an Archived row is no home', one('Archived', '🏗️TJ New Dev'), ['b1', 'dev']);
  check('a paused, finished or archived development keeps no home: each is a job of its own, even in TJ New Dev',
    [one('Prep', '🏗️TJ New Dev', { status: 'dormant' }), one('Prep', '🏗️TJ New Dev', { status: 'finished' }), one('Prep', '🏗️TJ New Dev', { archived_at: '2026-10-01' })], Array(3).fill(['b1:own', 'dev']));
  check('a sale beside a rental is one home: one of them Active makes it a listing', say(build([row('b1', 'dB', '', 'Prep'), row('b2', 'dB', '', 'Live', { kind: 'rental' })], [DEVS.brad])), ['b2:own', 'dev:listed(1)']);
  check('a relisted home: the sold row and the new one in TJ New Dev', say(build([row('b1', 'dB', '', 'Off market'), row('b2', 'dB', '', 'Prep')], [DEVS.brad])), ['b1:own', 'dev(1)']);
  check('our own purchase of the lot is no home', say(build([row('b1', 'dB', '', 'Prep'), row('b9', 'dB', '', 'Sold', { side: 'buy' })], [DEVS.brad])), ['b9', 'dev(1)']);

  const two = (a, b) => say(build([a, b], [DEVS.union]));
  check('two homes in TJ New Dev show once, on their lot', two(row('u1', 'dU', 'House 1', 'Prep'), row('u2', 'dU', 'House 2', 'Prep')), ['dev(1,2)']);
  check('one of two listed: the other stays with the lot, which is not listed', two(row('u1', 'dU', '', 'Prep'), row('u2', 'dU', '2', 'Live')), ['u2:own', 'dev(1)']);
  check('one sold and one for sale: both are listings', two(row('u1', 'dU', '', 'Sold'), row('u2', 'dU', 'House 2', 'Live')), ['u1:own', 'u2:own', 'dev:listed']);
  check('one sold and one not known to the workspace: the lot stays', say(build([row('u1', 'dU', '', 'Sold')], [DEVS.union])), ['u1:own', 'dev']);
  check('the house listing is home 1 whatever its unit says', build([row('u1', 'dU', 'House 7', 'Prep')], [DEVS.union])[0].homes.map(h => h.n), [1]);
  check('a unit in the address line, or in a column of its own, is read', [build([row('u2', 'dU', '', 'Prep', { core: { address: '304 Union Ln, House 2' } })], [DEVS.union])[0].homes[0].n,
    build([row('u2', 'dU', '', 'Prep', { core: undefined, unit: 'House 2' })], [DEVS.union])[0].homes[0].n], [2, 2]);
  check('a third house folds too', say(build([row('u1', 'dU', '', 'Live'), row('u2', 'dU', '2', 'Live'), row('u3', 'dU', '3', 'Prep')], [DEVS.union])), ['u1:own', 'u2:own', 'dev:listed(3)']);

  const mk = (id, unit, price, agent) => row(id, 'dU', unit, 'Prep', { core: { address: '304 Union Ln', unit, price, agentIds: [agent] }, match: { list: [{ code: 'M6', key: 'M6', text: 'No Drive folder is linked.' }], dismissed: {} } });
  const lot = build([mk('u1', '', 100, 'agent-a'), mk('u2', 'House 2', 200, 'agent-b')], [DEVS.union])[0];
  check('the lot carries each home: its number, name, page, task and state', lot.homes[1], { id: 'u2', n: 2, name: '304 Union Ln - House 2', href: 'job/?listing=u2', asanaUrl: 'https://app.asana.com/0/0/772', market: 'NJ', stage: 'Prep', agentIds: ['agent-b'], suggestedAgentIds: [] });
  check('house stays the house listing\'s; two homes show no price; the agents are both homes\'', [lot.house.id, lot.price, lot.agentIds, lot.mismatches], ['u1', '', ['agent-a', 'agent-b'], 2]);
  const items = W.matchByJob([lot], [])[0].items;
  check('an Errors line keeps its home\'s id and task, and on a two-home lot starts with the house', items.map(i => [i.id, i.table, i.text, i.asanaUrl.slice(-3)]),
    [['u1', 'properties', 'House 1: No Drive folder is linked.', '771'], ['u2', 'properties', 'House 2: No Drive folder is linked.', '772']]);
  const single = build([row('b1', 'dB', '', 'Prep', { match: { list: [{ code: 'M6', key: 'M6', text: 'No folder.' }], dismissed: {} } })], [Object.assign({ asana_project_gid: '900' }, DEVS.brad)]);
  check('one home: the line reads as before and opens the home\'s own task, not the project', W.matchByJob(single, [])[0].items.map(i => [i.text, i.asanaUrl]), [['No folder.', 'https://app.asana.com/0/0/771']]);
  check('a folded home\'s changes show on its development', W.recentChanges([{ id: 'c', property_id: 'u2', at: '2026-10-19T12:00:00Z', field: 'drive_folder', new_value: 'x' }], [lot], 5).map(c => [c.job, c.href]), [['304 Union Ln', 'job/?dev=304-union-ln']]);

  const once = (all, list) => W.onceEach(all, list).map(j => j.id);
  const sold = build([row('u1', 'dU', '', 'Sold'), row('u2', 'dU', 'House 2', 'Live'), row('u9', 'dU', '', 'Sold', { side: 'buy' })], [DEVS.union]);
  check('onceEach takes out a development whose every home is among the jobs given', once(sold, sold), ['u1', 'u2', 'u9']);
  check('onceEach keeps it for a person who may not list one of them', once(sold.filter(j => j.id !== 'u1'), sold.filter(j => j.type === 'development')), ['dU']);
  const gone = build([row('u1', 'dU', '', 'Sold'), row('u2', 'dU', 'House 2', 'Sold')], [DEVS.union]), devOnly = l => l.filter(j => j.type === 'development');
  check('every home sold: nothing is being built, so the development leaves the list of a person who may list none of them too', once(devOnly(gone), devOnly(gone)), []);
  check('...but not while one is ready to list, or still being built', [once([], devOnly(build([row('u1', 'dU', '', 'Sold'), row('u2', 'dU', 'House 2', 'Prep', { asana: { section: 'In Prep to List' } })], [DEVS.union]))), once([], devOnly(build([row('u1', 'dU', '', 'Sold'), row('u2', 'dU', 'House 2', 'Prep')], [DEVS.union])))], [['dU'], ['dU']]);
  check('onceEach never counts our own purchase as a home', once(sold.filter(j => j.id !== 'u1' && j.id !== 'u2'), sold.filter(j => j.type === 'development')), ['dU']);
  check('onceEach leaves a development whose homes are still being built', once(build([row('b1', 'dB', '', 'Prep')], [DEVS.brad]), build([row('b1', 'dB', '', 'Prep')], [DEVS.brad])), ['dB']);

  const casa = { id: 'dC', slug: 'casa-avenida', label: 'Casa Avenida', market: 'FL', milestones: {} };
  const units = build([row('c1', 'dC', '1', 'Live'), row('c2', 'dC', '2', 'Prep')], [casa]);
  /* the review's safeguards */
  const G = o => Object.assign({ core: { address: '304 Union Ln', unit: 'House 2', agentIds: [] }, asana: { section: 'Active', gone: '2026-12-20T10:00:00Z' } }, o);
  check('a house listing that does not point back still folds, unless it names another development', [say(build([row('b1', null, '', 'Prep')], [DEVS.brad])), say(build([row('b1', 'dX', '', 'Prep')], [DEVS.brad]))], [['dev(1)'], ['b1', 'dev']]);
  const both = build([row('u1', 'dU', 'House 1', 'Live', { asana: { section: 'Active' } }), row('u2', 'dU', 'House 2', 'Prep', { asana: { section: '🏗️TJ New Dev', gone: '2026-12-20T10:00:00Z' } }), row('u9', 'dU', 'House 2', 'Prep', { asana: { section: 'In Prep to List' } })], [DEVS.union]);
  const lotJ = both.find(j => j.type === 'development');
  check('a row whose task is gone does not hold its house back when the house has another', [lotJ.homesListed, lotJ.homeRows, lotJ.homes.map(h => [h.id, h.gone])], [true, [['u1'], ['u9']], [['u2', true]]]);
  check('the same from a read with only the column', build([row('u1', 'dU', 'House 1', 'Live', { asana: { section: 'Active' } }), row('u2', 'dU', 'House 2', 'Prep', { gone: '2026-12-20T10:00:00Z' }), row('u9', 'dU', 'House 2', 'Prep', { asana: { section: 'In Prep to List' } })], [DEVS.union]).find(j => j.type === 'development').homesListed, true);
  check('the only row a house has counts, gone or not', build([row('u1', 'dU', 'House 1', 'Live', { asana: { section: 'Active' } }), row('u2', 'dU', 'House 2', 'Prep', { asana: { section: '🏗️TJ New Dev', gone: 'x' } })], [DEVS.union]).find(j => j.type === 'development').homesListed, false);
  check('a lot takes its agents from its listed homes too', build([row('u1', 'dU', 'House 1', 'Prep'), row('u2', 'dU', 'House 2', 'Live', { asana: { section: 'Active' }, core: { address: '304 Union Ln', unit: 'House 2', agentIds: ['agent-z'] } })], [DEVS.union]).find(j => j.type === 'development').agentIds.includes('agent-z'), true);
  const lh = (ps, o) => W.lotHomes(DEVS.union, ps, o).map(h => [h.n, h.id, h.href]);
  check('lotHomes: one a house, the one not gone and still for sale first; the house listing by the lot\'s page', lh([row('u1', 'dU', 'House 1', 'Sold'), G(row('u3', 'dU', 'House 2', 'Live')), row('u2', 'dU', 'House 2', 'Prep')].map((p, i) => i === 1 ? Object.assign(p, { asana: { gone: 'x' } }) : p)), [[1, 'u1', '?dev=304-union-ln'], [2, 'u2', '?listing=u2']]);
  check('lotHomes: an agent is given no closed house', lh([row('u1', 'dU', 'House 1', 'Sold'), row('u2', 'dU', 'House 2', 'Live')], { open: true }), [[2, 'u2', '?listing=u2']]);
  check('a development not in the list is exactly as before', [say(units), units.some(j => 'homes' in j || 'homesListed' in j || 'ownListing' in j)], [['c1', 'c2', 'dev'], false]);
  /* how many homes a development started from the form has: its own facts, then the list in code (R12) */
  const made = (homes, o) => Object.assign({ id: 'dM', slug: '12-sample-ln', label: '12 Sample Ln', market: 'NJ', milestones: {}, facts: { kind: 'sfh', homes } }, o);
  check('homesOf: the facts say it, as the row holds them or as a small read names the column', [W.homesOf(made(1)), W.homesOf(made(2)), W.homesOf({ slug: '12-sample-ln', homes: 2 })], [1, 2, 2]);
  check('homesOf: anything but 1 or 2 is nothing', [0, 3, '2', null, [2], true, 1.5].map(h => W.homesOf(made(h))), [0, 0, 0, 0, 0, 0, 0]);
  check('homesOf: the nine in the list are unchanged, with facts that say nothing', Object.keys(W.HOMES).map(s => W.homesOf({ slug: s, facts: { kind: 'sfh' }, homes: null }) === W.HOMES[s]), Array(9).fill(true));
  check('a development with homes in its facts folds them as one in the list does', say(build([row('m1', 'dM', '1', 'Prep'), row('m2', 'dM', '2', 'Prep')], [made(2)])), ['dev(1,2)']);
  check('and reads the same from the small column', say(build([row('m1', 'dM', '1', 'Prep')], [{ id: 'dM', slug: '12-sample-ln', label: '12 Sample Ln', market: 'NJ', homes: 1 }])), ['dev(1)']);
  ['ws-jobs.js', 'calendar-page.js'].forEach(f => check(f + ': its small read of developments asks for the homes', /homes:facts->homes/.test(require('fs').readFileSync(require('path').join(__dirname, '..', 'assets', 'js', f), 'utf8')), true));
  const LINKS = require('../assets/js/dev-pipeline.js').LINKS, lots = Array.from(new Set(Object.keys(LINKS).filter(g => LINKS[g].lot).map(g => LINKS[g].slug))).sort();
  check('the two-home lots are the ones the pipeline links name', Object.keys(W.HOMES).filter(s => W.HOMES[s] === 2).sort(), lots);
}

/* the completion date (D169): what the workspace holds, else Asana's open certificate of occupancy */
{
  const c = o => { const j = W.devJob(Object.assign({ id: 'd', slug: 'x', label: 'X', milestones: {} }, o), TODAY); return [j.completion, j.completionOn, j.completionFrom]; };
  const open = { overview: { asanaOpen: { tco: '2027-05-01' } } };
  check('completion: the fact, typed or from a fact sheet, wins', c(Object.assign({ facts: { completion: 'Q4 2027' } }, open)), ['Q4 2027', 'Q4 2027', null]);
  check('completion: with none, Asana\'s open date, and it says so', c(open), ['May 1, 2027', '2027-05-01', 'Asana']);
  check('completion: nothing open, no date on it, or the certificate ticked: none', [c({}), c({ overview: { asanaOpen: { tco: null } } }), c(Object.assign({ milestones: { tco: { done: true, on: '2026-09-01', source: 'Matt' } } }, open))], Array(3).fill(['', null, null]));
}

/* places and deals: a deal knows its place, a Lead is a deal at Pitch, and our own purchases stay off the lists */
{
  const deal = (over) => Object.assign({ id: 'x1', slug: '7-place-st', label: '7 Place St', kind: 'sale', market: 'NJ', stage: 'Live', core: { address: '7 Place St' },
    folder_state: 'unlinked', place_id: 'pl1', side: 'list', created_at: '2026-09-01T12:00:00Z' }, over || {});
  const one = (over) => W.buildJobs({ properties: [deal(over)], pitches: [], devProjects: [], changes: [] }, TODAY)[0];
  const j = one();
  check('placeId, side and createdAt reach the job', [j.placeId, j.side, j.createdAt], ['pl1', 'list', '2026-09-01T12:00:00Z']);
  const lead = one({ stage: 'Pitch', milestones: { pitchedOn: { on: '2026-10-02', planned: false } } });
  check('a Pitch deal is type pitch and opens by listing', [lead.type, lead.fromDeal, lead.href], ['pitch', true, 'job/?listing=7-place-st']);
  check('a Lead\'s pitch date comes from its milestones', [lead.pitchedOn, one({ stage: 'Pitch' }).pitchedOn, one({ stage: 'Pitch', milestones: { pitchedOn: '2026-07-28' } }).pitchedOn],
    ['2026-10-02', null, '2026-07-28']);
  const undated = W.buildJobs({ properties: [deal({ milestones: { pitchedOn: { on: '2026-06-01' } } })],
    pitches: [{ id: 'q8', slug: 'q8', label: 'Q8', outcome: 'won', won_property_id: 'x1', pitched_on: null }], devProjects: [], changes: [] }, TODAY)[0];
  check('a won pitch with no date leaves the deal\'s own pitch date', undated.pitchedOn, '2026-06-01');
  /* the old pitches row's day counts only where the listing's task has no Pitch field at all: the three places that read it */
  { const won = (fields, ms, changes) => W.buildJobs({ properties: [deal({ asana: fields ? { fields } : undefined, milestones: ms || {} })],
      pitches: [{ id: 'q7', slug: 'q7', label: 'Q7', outcome: 'won', won_property_id: 'x1', pitched_on: '2026-06-08' }], devProjects: [], changes: changes || [] }, TODAY)[0];
    const MOVE = [{ property_id: 'x1', field: 'stage', old_value: 'Pitch', new_value: 'Live', at: '2026-09-01T16:00:00Z' }];
    const look = j => [j.pitchedOn, j.bars.filter(b => b.s === 'pitch').map(b => [b.from, b.to])];
    check('old pitch row, a task with no Pitch field: its day is used, on the bar too', [look(won({}, {}, MOVE)), look(won(undefined, { pitchedOn: { on: '2026-07-01' } }, MOVE))],
      Array(2).fill(['2026-06-08', [['2026-06-08', '2026-09-01']]]));
    check('old pitch row, a task whose Pitch field is filled: Asana\'s day, on the bar too', look(won({ '🗓️ Pitch': '2026-07-01' }, { pitchedOn: { on: '2026-07-01' } }, MOVE)), ['2026-07-01', [['2026-07-01', '2026-09-01']]]);
    check('old pitch row, a task whose Pitch field was cleared: no pitch day and no bar', look(won({ '🗓️ Pitch': null }, {}, MOVE)), [null, []]);
    check('...and no move to end a bar that is not there', won({ '🗓️ Pitch': null }, {}, MOVE).bars.map(b => [b.s, b.from]), [['live', '2026-09-01']]);
    const at = (fields) => W.buildJobs({ properties: [deal({ stage: 'Pitch', asana: { fields }, milestones: {} })], pitches: [{ id: 'q7', slug: 'q7', label: 'Q7', outcome: 'won', won_property_id: 'x1', pitched_on: '2026-06-08' }], devProjects: [], changes: [] }, TODAY)[0].done.Pitch || null;
    check('old pitch row: the Pitch step\'s day follows the same rule', [at({}), at({ '🗓️ Pitch': null })], ['2026-06-08', null]); }
  check('a Pitch deal has steps and no Link folder flag', [lead.steps[0], lead.stageIdx, lead.flags, lead.chip], ['Pitch', 0, [], 'pre']);
  const withErr = one({ stage: 'Pitch', match: { list: [{ code: 'M6', key: 'M6', text: 'No folder.' }], dismissed: {} } });
  const oldPitch = W.buildJobs({ properties: [], pitches: [{ id: 'q9', slug: 'q9', label: 'Q9', market: 'NJ', outcome: 'open' }], devProjects: [], changes: [] }, TODAY)[0];
  oldPitch.match = [{ code: 'M6', key: 'M6', text: 'x' }];
  check('a pitch deal\'s Errors row points at properties', W.matchByJob([withErr, oldPitch], []).map(g => [g.id, g.table]), [['x1', 'properties'], ['q9', 'pitches']]);
  const buy = one({ side: 'buy', stage: 'Sold', stage_source: 'Asana' });
  check('a purchase has no flags, no archive task and no Elliman badge',
    [buy.flags, W.taskFlags([buy]), buy.sync.filter(s => s.src === 'DE')[0].ok], [[], [], null]);
  const R = require('../helper/weekly-report.js');
  const rows = [deal({ id: 'y1', slug: 'y1' }), deal({ id: 'y2', slug: 'y2', side: 'buy', place_id: 'pl2' })];
  check('the weekly email doesn\'t count a purchase as a listing', R.build({ properties: rows }, { today: TODAY }).counts.live, 1);
}

/* stage 4: archived is a view (isArchived), the stage is never rewritten; closed deals are marked, not dropped */
{
  const arch = (over) => Object.assign({ id: 'a1', slug: 'a1', label: '9 Past St', kind: 'sale', market: 'NYC', stage: 'Sold', stage_source: 'Asana', core: { address: '9 Past St' } }, over);
  check('isArchived: Archived, Sold, Rented and Off market only', ['Pitch', 'Prep', 'Live', 'Accepted offer', 'In contract', 'Sold', 'Rented', 'Off market', 'Archived', null]
    .map(s => W.isArchived({ stage: s })), [false, false, false, false, false, true, true, true, true, false]);
  check('isArchived: a row with nothing is not archived', [W.isArchived(null), W.isArchived({})], [false, false]);
  const all = [arch({ id: 's', stage: 'Sold' }), arch({ id: 'r', stage: 'Rented', kind: 'rental' }), arch({ id: 'o', stage: 'Off market' }),
    arch({ id: 'x', stage: 'Archived', stage_source: 'Matt' }), arch({ id: 'l', stage: 'Live' }), arch({ id: 'c', stage: 'In contract' })];
  const dflt = W.buildJobs({ properties: all, pitches: [], devProjects: [], changes: [] }, TODAY);
  check('buildJobs default leaves out only stage Archived', dflt.map(j => j.id), ['s', 'r', 'o', 'l', 'c']);
  check('Sold, Rented and Off market Jobs are closed, the rest are not', dflt.map(j => [j.id, j.closed]), [['s', true], ['r', true], ['o', true], ['l', false], ['c', false]]);
  check('with archived: true the Archived stage is in too', W.buildJobs({ properties: all, pitches: [], devProjects: [], changes: [] }, TODAY, { archived: true }).map(j => j.id), ['s', 'r', 'o', 'x', 'l', 'c']);
  check('a development Job keeps its own archived flag and no closed', W.buildJobs({ properties: [], pitches: [], devProjects: archDev, changes: [] }, TODAY, { archived: true }).map(j => [j.archived, j.closed, j.archivedWhy]), [[true, undefined, 'Archived by hand']]);
  // archivedWhy
  const why = (over, extra) => W.buildJobs(Object.assign({ properties: [arch(over)], pitches: [], devProjects: [], changes: [] }, extra || {}), TODAY, { archived: true })[0].archivedWhy;
  check('archivedWhy: Sold and Rented say the closing year', [why({ milestones: { closedOn: { on: '2025-03-04', planned: false } } }),
    why({ stage: 'Rented', milestones: { closedOn: { on: '2024-11-30' } } })], ['Sold 2025', 'Rented 2024']);
  check('archivedWhy: no Closing milestone, the close date, then the year of the stage move', [why({ core: { address: '9 Past St', closeDate: '2023-06-01' } }),
    why({}, { changes: [{ id: 'k1', property_id: 'a1', at: '2022-05-05T15:00:00Z', field: 'stage', old_value: 'In contract', new_value: 'Sold' }] }), why({})], ['Sold 2023', 'Sold 2022', 'Sold']);
  check('archivedWhy: a stage move older than the change window comes in through stageMoves', why({}, { stageMoves: [{ property_id: 'a1', old_value: 'In contract', new_value: 'Sold', at: '2019-02-03T15:00:00Z' }, { property_id: 'a1', old_value: 'Prep', new_value: 'Live', at: '2018-01-01T15:00:00Z' }] }), 'Sold 2019');
  check('archivedWhy: Off market', why({ stage: 'Off market' }), 'Off market');
  const lost = { stage: 'Archived', stage_source: 'Matt', milestones: { pitchedOn: { on: '2025-01-05', planned: false } } };
  check('archivedWhy: Archived rows read by who and what', [why(lost), why({ stage: 'Archived', stage_source: 'Matt' }), why({ stage: 'Archived', stage_source: 'DE' }), why({ stage: 'Archived', stage_source: null }), why({ stage: 'Archived', stage_source: 'seed' })],
    ['Pitch lost', 'Archived by hand', 'Sold on Elliman', 'Archived', 'Archived']);
  const every = W.buildJobs({ properties: all, pitches: [], devProjects: archDev, changes: [] }, TODAY, { archived: true });
  check('archivedWhy: a pitch added by mistake says so, from the whole row or a short read', [why(Object.assign({}, lost, { asana: { offWhy: 'mistake' } })), why(Object.assign({}, lost, { off_why: 'mistake' }))], ['Added by mistake', 'Added by mistake']);
  check('every closed or Archived Job carries archivedWhy, an open one none', every.map(j => [j.id, !!j.archivedWhy]), [['s', true], ['r', true], ['o', true], ['x', true], ['l', false], ['c', false], ['da', true]]);
  // the closing facts
  const cj = W.buildJobs({ properties: [arch({ core: { address: '9 Past St', closePrice: 1250000, closeDate: '2025-03-04', propertyType: 'Condo', price: 1300000 }, milestones: { closedOn: { on: '2025-03-05' } } })], pitches: [], devProjects: [], changes: [] }, TODAY)[0];
  check('a Job carries closePrice, closeDate, propertyType and closedOn (the Closing milestone first)', [cj.closePrice, cj.closeDate, cj.propertyType, cj.closedOn], [1250000, '2025-03-04', 'Condo', '2025-03-05']);
  const nj = W.buildJobs({ properties: [arch({ stage: 'Live' })], pitches: [], devProjects: [], changes: [] }, TODAY)[0];
  check('a Job with no closing facts has none', [nj.closePrice, nj.closeDate, nj.propertyType, nj.closedOn], [null, null, '', null]);
}

/* ---------- decision 28: an archived deal's open marketing work stays on the to-do list ---------- */
{
  const SJ = require('../assets/js/sheet-job.js');
  const T28 = '2026-12-10';
  const dp = (id, over) => Object.assign({ id, slug: id, label: id, kind: 'sale', market: 'NYC', stage: 'Sold', stage_source: 'Asana', side: 'list', folder_state: 'linked', drive_folder: 'x',
    core: { address: id + ' Work St', price: 2100000, propertyType: 'Co-op', agentIds: ['katie-cook'] }, milestones: { closedOn: { on: '2026-11-20', planned: false } } }, over || {});
  const work = (props, extra) => W.archivedWork(W.buildJobs(Object.assign({ properties: props, pitches: [], devProjects: [], changes: [] }, extra && extra.rows), T28, { archived: true, requests: extra && extra.requests }), T28).map(l => l.job.split(' ')[0] + ': ' + l.text);
  // (3) a sale sold 20 days ago, no Just Sold postcard
  check('28: a sale closed 20 days ago with no Just Sold postcard', work([dp('a1')]), ['a1: Just Sold postcard not made']);
  check('28: the postcard line is a to-do line with the job link and market', W.archivedWork(W.buildJobs({ properties: [dp('a1')], pitches: [], devProjects: [], changes: [] }, T28, { archived: true }), T28).map(l => [l.href, l.market, l.kind]), [['job/?listing=a1', 'NYC', 'marketing']]);
  check('28: a Just Sold postcard already made: no line', work([dp('a1')], { rows: { documents: [{ property_id: 'a1', tool: 'postcard-sold', built_from: { v: 2 }, output: null }] } }), []);
  check('28: closed 91 days ago: no line', work([dp('a2', { milestones: { closedOn: { on: '2026-09-10', planned: false } } })]), []);
  check('28: closed exactly 90 days ago: still a line', work([dp('a3', { milestones: { closedOn: { on: '2026-09-11', planned: false } } })]), ['a3: Just Sold postcard not made']);
  check('28: a rental has no Just Sold postcard', work([dp('a4', { kind: 'rental', stage: 'Rented' })]), []);
  check('28: an imported past deal has none', work([dp('a5', { core: { address: '5 Past St', history: true } })]), []);
  check('28: closed date from core.closeDate when there is no Closing milestone', work([dp('a6', { milestones: {}, core: { address: '6 Work St', closeDate: '2026-12-01' } })]), ['6: Just Sold postcard not made']);
  check('28: no close date at all: no line', work([dp('a7', { milestones: {} })]), []);
  check('28: an Elliman-only unit sold on Elliman (stage Archived, a close price) counts from the day it moved to Archived',
    work([dp('a8', { stage: 'Archived', stage_source: 'DE', milestones: {}, core: { address: '8 Unit St', closePrice: 900000 } })], { rows: { changes: [{ property_id: 'a8', at: '2026-12-02T15:00:00Z', field: 'stage', old_value: 'In contract', new_value: 'Archived' }] } }), ['8: Just Sold postcard not made']);
  check('28: the same unit moved to Archived 120 days ago: no line',
    work([dp('a9', { stage: 'Archived', stage_source: 'DE', milestones: {}, core: { address: '9 Unit St', closePrice: 900000 } })], { rows: { changes: [], stageMoves: [{ property_id: 'a9', at: '2026-08-10T15:00:00Z', old_value: 'In contract', new_value: 'Archived' }] } }), []);
  check('28: a hand archive that never sold has no postcard line', work([dp('b1', { stage: 'Archived', stage_source: 'Matt', milestones: {}, core: { address: '1 Hand St' } })]), []);
  check('28: a live deal never earns an archived line', work([dp('b2', { stage: 'Live' })]), []);
  check('28: our own purchase never does', work([dp('b3', { side: 'buy' })]), []);
  // (1) a stale piece, on a closed deal and a hand archive
  const sold = dp('c1'), was = SJ.builtFrom({}, sold, {}); was.facts.price = 2250000;
  check('28: a stale piece on a closed deal', work([dp('c1', { milestones: { closedOn: { on: '2025-01-05', planned: false } } })], { rows: { documents: [{ property_id: 'c1', tool: 'showsheet', built_from: Object.assign({}, was), output: { name: 'a.pdf' } }] } }), ['c1: Showsheet out of date']);
  // (2) a piece being made (waiting or working), never a done or failed one
  check('28: a piece request still waiting or working', work([dp('d1', { milestones: {} })], { requests: [{ property_id: 'd1', tool: 'postcard-sold', status: 'waiting' }, { property_id: 'd1', tool: 'brochure', status: 'working' }, { property_id: 'd1', tool: 'showsheet', status: 'done' }, { property_id: 'd1', tool: 'seller', status: 'failed' }] }),
    ['d1: Just Sold postcard being made', 'd1: Brochure being made']);
  check('28: a development never earns a line', W.archivedWork(W.buildJobs({ properties: [], pitches: [], devProjects: [{ id: 'dv1', slug: 'dv1', label: 'Dev', archived_at: '2026-05-01T00:00:00Z' }], changes: [] }, T28, { archived: true }), T28), []);
}

/* ---------- stage 6, decision 47: a deal that is over never shows Asana's asking price ---------- */
{
  const deal = (over) => Object.assign({ id: 'o1', slug: 'o1', label: '8 Over St', kind: 'sale', market: 'NYC', stage: 'Sold', side: 'list', folder_state: 'unlinked', drive_folder: null,
    core: { address: '8 Over St', price: 2100000 }, milestones: {} }, over || {});
  const priceOf = (row) => W.buildJobs({ properties: [row], pitches: [], devProjects: [], changes: [] }, '2026-12-10', { archived: true })[0].price;
  check('a Sold deal with only Asana\'s asking price shows none', priceOf(deal()), '');
  check('a Sold deal shows Elliman\'s close price', priceOf(deal({ core: { address: '8 Over St', price: 2100000, closePrice: 1950000 } })), '$1,950,000');
  check('an Off market deal shows none', priceOf(deal({ stage: 'Off market' })), '');
  check('a Rented deal shows its close figure, not the asking rent', [priceOf(deal({ kind: 'rental', stage: 'Rented', core: { address: '8 Over St', price: 9000 } })),
    priceOf(deal({ kind: 'rental', stage: 'Rented', core: { address: '8 Over St', price: 9000, closePrice: 8500 } }))], ['', '$8,500/mo']);
  check('Elliman\'s snapshot price does not stand in for a close price on a Sold deal', priceOf(deal({ de: { price: 2200000 } })), '');
  check('a Live deal is unchanged', priceOf(deal({ stage: 'Live' })), '$2,100,000');
  check('a deal in contract is unchanged', priceOf(deal({ stage: 'In contract' })), '$2,100,000');
}

/* ---------- stage 4: an imported past deal (core.history, decision 31) is a finished record ---------- */
{
  const past = (over) => Object.assign({ id: 'h1', slug: 'h1', label: '7 Past St', kind: 'sale', market: 'NYC', stage: 'Sold', stage_source: 'Asana', side: 'list',
    folder_state: 'unlinked', drive_folder: null, de_listing_id: null, created_at: '2024-05-01T12:00:00Z',
    core: { address: '7 Past St', price: 2100000, beds: 2, baths: 2, history: true, closeDate: '2024-05-01' }, milestones: {} }, over || {});
  const jobOf = (row) => W.buildJobs({ properties: [row], pitches: [], devProjects: [], changes: [] }, '2026-12-10', { archived: true })[0];
  const live = jobOf(past({ core: { address: '7 Past St', price: 2100000, beds: 2, baths: 2 } }));
  check('history: the same deal without the mark has the Link folder and Match DE flags (control)', live.flags.map(f => f.k), ['link', 'de']);
  const h = jobOf(past());
  check('history: a past deal has no Drive or Elliman flag, even with a broken folder', [h.flags, jobOf(past({ folder_state: 'broken' })).flags], [[], []]);
  check('history: no price while Elliman has none (never Asana\'s)', [h.price, h.history], ['', true]);
  check('history: its price is Elliman\'s close price', jobOf(past({ core: { address: '7 Past St', price: 2100000, closePrice: 1950000, history: true } })).price, '$1,950,000');
  check('history: a rental\'s is a monthly figure', jobOf(past({ kind: 'rental', stage: 'Rented', core: { address: '7 Past St', price: 9000, closePrice: 8500, history: true } })).price, '$8,500/mo');
  check('history: it shows a date and a year under Show archived', [h.closedOn, h.archivedWhy], ['2024-05-01', 'Sold 2024']);
  check('history: a change row of field history reads as its note', [
    W.changeTitle({ field: 'history', new_value: true, note: 'From Asana\'s past listings', source: 'Helper' }),
    W.changeTitle({ field: 'history', new_value: true })], ['From Asana\'s past listings', 'From past listings']);
}

/* ---------- which dates are an earlier deal's: the edges ---------- */
{
  const L = (stage, ms, since) => Object.keys(W.leftOver(stage, ms, since));
  check('Accepted offer with the last contract day still there: a closing after this offer could be either\'s', W.leftOver('Accepted offer', { acceptedOfferOn: '2026-12-20', contractOn: '2026-09-01', boardInterviewOn: '2026-10-01', ccOn: '2027-02-15' }), { contractOn: 1, boardInterviewOn: 1, ccOn: 2 });
  check('an offer on the day it came back is the new one', L('Live', { acceptedOfferOn: '2026-12-20', ccOn: '2027-02-15' }, '2026-12-20'), []);
  // by the day each was typed (`old`, asana-map.js), which beats the days themselves, in every market
  const M = o => { const m = {}; Object.keys(o).forEach(k => { m[k] = { on: o[k][0], planned: false, old: o[k][1] }; }); return m; };
  ['NYC', 'NJ', 'FL'].forEach(market => {
    const go = (stage, ms, since) => W.buildJobs({ properties: [{ id: 'x', slug: 'x', label: 'x', kind: 'sale', market, stage, core: {}, milestones: M(ms), asana: { statusSince: since } }] }, '2026-11-20')[0].dates.map(d => d.label);
    check(market + ': a closing typed for the last deal is its own, even after this offer', go('Accepted offer', { acceptedOfferOn: ['2026-11-18', false], ccOn: ['2026-12-15', true] }, '2026-11-18'), ['Accepted offer', 'Contract closing (earlier deal)']);
    check(market + ': typed again for this one, the same day as before, it shows', go('Accepted offer', { acceptedOfferOn: ['2026-11-18', false], contractOn: ['2026-09-01', true], ccOn: ['2026-11-19', false] }, '2026-11-18'), ['Contract signed (earlier deal)', 'Accepted offer', 'Contract closing']);
    check(market + ': in contract, with the last deal\'s board day and offer still there', go('In contract', { acceptedOfferOn: ['2026-07-01', true], contractOn: ['2026-11-10', false], boardApprovedOn: ['2026-08-01', true] }, '2026-11-10'), ['Accepted offer (earlier deal)', 'Board approved (earlier deal)', 'Contract signed']);
    check(market + ': no record of when it was typed: as it was before', go('Accepted offer', { acceptedOfferOn: ['2026-11-18', undefined], ccOn: ['2026-11-19', undefined] }, '2026-11-18'), ['Accepted offer', 'Contract closing']);
  });
  check('this deal\'s own first day not typed again: the same deal may be back, so each old one is to be checked', [W.leftOver('Accepted offer', M({ acceptedOfferOn: ['2026-07-01', true], ccOn: ['2026-12-15', true] })), W.leftOver('In contract', M({ contractOn: ['2026-07-20', true], ccOn: ['2026-12-15', true], closedOn: ['2025-01-01', true] }))], [{ acceptedOfferOn: 2, ccOn: 2 }, { contractOn: 2, ccOn: 2, closedOn: 1 }]);
  check('active again: a new offer typed before its stage is moved shows, the last deal\'s don\'t', W.leftOver('Live', M({ acceptedOfferOn: ['2026-11-01', false], ccOn: ['2026-12-15', true] })), { ccOn: 1 });
  {
    const go = (kind, stage) => W.buildJobs({ properties: [{ id: 'x', slug: 'x', label: 'x', kind, market: 'NYC', stage, core: {}, milestones: { acceptedOfferOn: { on: '2026-11-01' }, contractOn: { on: '2026-12-01', planned: true }, closedOn: { on: '2026-11-10' } } }] }, '2026-11-20')[0];
    check('a rental\'s dates go by a rental\'s words, a sale\'s as they were', ['rental', 'sale'].map(k => go(k, 'In contract').dates.map(d => d.label)), [['Application accepted', 'Rented', 'Lease signing'], ['Accepted offer', 'Closed', 'Contract']]);
    check('and so does what is coming up', [W.comingUp([go('rental', 'In contract')], '2026-11-20', 60).soon.map(l => l.label), W.aheadWords('Lease signing', '2026-12-01', '2026-11-20')], [['Lease signing'], 'Lease signing Dec 1']);
  }
  check('a closing day from before it came back is the earlier sale\'s, even typed afterwards; one on the day or later is this one\'s', ['2026-05-01', '2026-11-01', '2026-11-20'].map(on => W.leftOver('Live', { closedOn: { on, old: false } }, '2026-11-01')), [{ closedOn: 1 }, {}, {}]);
  check('sold keeps them all', W.leftOver('Sold', M({ acceptedOfferOn: ['2026-07-01', true], closedOn: ['2026-11-01', false] })), {});
  check('a relisted home\'s old closing is the earlier sale\'s; a later one isn\'t; with no day known nothing is said', [L('Live', { closedOn: '2025-06-09' }, '2026-10-01'), L('In contract', { closedOn: '2026-12-01' }, '2026-10-01'), L('Live', { closedOn: '2025-06-09' })], [['closedOn'], [], []]);
}

/* ---------- an archived listing's steps: only what it reached (the listings audit, L2) ---------- */
{
  const go = (o, ch) => W.buildJobs({ properties: [Object.assign({ id: 'x', slug: 'x', label: 'x', kind: 'sale', market: 'NYC', stage: 'Archived', core: {}, milestones: {} }, o)], pitches: [], devProjects: [],
    changes: (ch || []).map((c, i) => ({ id: i + 1, property_id: 'x', field: 'stage', old_value: c[0], new_value: c[1], at: '2026-0' + (i + 1) + '-05T15:00:00Z' })) }, '2026-11-20', { archived: true })[0];
  check('archived from Prep: never sold, never active', go({}, [['Pitch', 'Prep'], ['Prep', 'Archived']]).steps, ['Pitch', 'Prep', 'Archived']);
  check('archived with nothing known: no stage is claimed', go({}).steps, ['Pitch', 'Archived']);
  check('archived after it was listed', go({ milestones: { listedOn: { on: '2026-05-01' } } }).steps, ['Pitch', 'Prep', 'Live', 'Archived']);
  check('archived once sold keeps Sold; a rental keeps Rented', [go({ milestones: { closedOn: { on: '2026-05-01' } } }).steps.slice(-2), go({ kind: 'rental' }, [['Live', 'Rented'], ['Rented', 'Archived']]).steps.slice(-2)], [['Sold', 'Archived'], ['Rented', 'Archived']]);
  check('a closing still to come is not a sale', go({ milestones: { closedOn: { on: '2027-05-01', planned: true } } }).steps, ['Pitch', 'Archived']);
  check('it stands at Archived', (j => j.steps[j.stageIdx])(go({})), 'Archived');
}

/* ---------- a deal that fell through leaves its dates in Asana: none of them is this listing's next date (the listings audit, L1) ---------- */
{
  const T = '2026-11-20', D = o => { const m = {}; Object.keys(o).forEach(k => { m[k] = { on: o[k], planned: o[k] > T }; }); return m; };
  const LOST = { listedOn: '2026-09-01', acceptedOfferOn: '2026-10-01', contractOn: '2026-10-20', boardApprovedOn: '2026-12-01', ccOn: '2026-12-15' };
  const go = (stage, dates, since, kind) => W.buildJobs({ properties: [{ id: 'x', slug: 'x', label: 'x', kind: kind || 'sale', market: 'NYC', stage, core: {}, milestones: D(dates), asana: { statusSince: since } }] }, T)[0];
  const says = j => [(W.keyDate(j, T) || {}).text, W.comingUp([j], T, 60).soon.map(l => l.label), W.dateLine(j, T, 14).text];
  check('lost deal: back on the market, nothing of the deal is next or coming up', says(go('Live', LOST, '2026-11-10')), ['Active since Sep 1', [], 'Active since Sep 1']);
  check('lost deal: the same with no day known for the move', says(go('Live', LOST, null)), ['Active since Sep 1', [], 'Active since Sep 1']);
  check('lost deal: and for a rental', says(go('Live', LOST, '2026-11-10', 'rental'))[1], []);
  check('lost deal: its dates are all still listed, each said to be the earlier deal\'s, none a plan', go('Live', LOST, '2026-11-10').dates.map(d => [d.label, d.on, d.planned]),
    [['Listed', '2026-09-01', false], ['Accepted offer (earlier deal)', '2026-10-01', false], ['Contract signed (earlier deal)', '2026-10-20', false], ['Board approved (earlier deal)', '2026-12-01', false], ['Contract closing (earlier deal)', '2026-12-15', false]]);
  check('lost deal: an exclusive\'s end is not a deal\'s date', says(go('Live', Object.assign({ exclusiveExpiresOn: '2026-12-10' }, LOST), '2026-11-10'))[1], ['Exclusive expires']);
  const next = Object.assign({}, LOST, { acceptedOfferOn: '2026-11-18' });
  check('a new offer: the last deal\'s contract, board and closing days are not its own', [says(go('Accepted offer', next, '2026-11-18')), Object.keys(W.leftOver('Accepted offer', D(next)))], [['No closing date', [], 'No closing date'], ['contractOn', 'boardApprovedOn', 'ccOn']]);
  check('a new offer: a closing day after it is one to check, one before it is the last deal\'s', go('Accepted offer', Object.assign({}, next, { boardInterviewOn: '2026-11-02' }), '2026-11-18').dates.filter(d => d.old).map(d => d.label), ['Contract signed (earlier deal)', 'Board interview (earlier deal)', 'Board approved (maybe the earlier deal\'s, check Asana)', 'Contract closing (maybe the earlier deal\'s, check Asana)']);
  check('a new offer with no contract yet keeps the closing day it was given', says(go('Accepted offer', { acceptedOfferOn: '2026-11-18', ccOn: '2026-12-30' }, '2026-11-18'))[1], ['Contract closing']);
  check('a first deal is as it was, offer and contract', ['Accepted offer', 'In contract'].map(s => says(go(s, LOST, '2026-10-20'))[1]), [['Board approval', 'Contract closing'], ['Board approval', 'Contract closing']]);
  check('a new deal put in before its stage is moved keeps its dates', says(go('Live', Object.assign({}, LOST, { acceptedOfferOn: '2026-11-15', contractOn: '2026-11-19' }), '2026-11-10'))[1], ['Board approval', 'Contract closing']);
  check('a sold listing keeps every date', go('Sold', Object.assign({ closedOn: '2026-11-15' }, LOST), '2026-11-15').dates.some(d => d.old), false);
  check('a page that reads the day alone gets the same answer', W.buildJobs({ properties: [{ id: 'x', slug: 'x', label: 'x', stage: 'Live', core: {}, milestones: D({ acceptedOfferOn: '2026-11-15', ccOn: '2026-12-15' }), status_since: '2026-11-10' }] }, T)[0].dates.map(d => !!d.old), [false, false]);
}

/* ---------- the row's one date and Coming up (stage 11b) ---------- */
{
  const T = '2026-12-14';
  const J = (o) => Object.assign({ type: 'listing', stage: 'Live', name: 'x', dates: [], match: [] }, o);
  const d = (key, on) => ({ key, on, label: 'whatever', planned: on > T });
  const kd = (o) => { const k = W.keyDate(J(o), T); return k && [k.kind, k.text]; };
  check('keyDate: a passed contract closing (the Errors line M34) is late, whatever else is dated',
    kd({ stage: 'In contract', match: [{ code: 'M34', values: { ccOn: '2026-12-01' } }], dates: [d('boardInterviewOn', '2026-12-20')] }), ['late', 'Contract closing Dec 1, late']);
  check('keyDate: a passed contract closing with no Errors line (dismissed, a rental, inside the grace) is not late',
    kd({ stage: 'In contract', dates: [d('ccOn', '2026-12-12')] }), ['soft', 'No closing date']);
  check('keyDate: the nearest date ahead, in its planned wording', kd({ stage: 'In contract', dates: [d('contractOn', '2026-11-01'), d('ccOn', '2027-01-09'), d('boardInterviewOn', '2026-12-18')] }), ['soon', 'Board interview Dec 18']);
  check('keyDate: today counts as ahead and says today', kd({ stage: 'In contract', dates: [d('ccOn', T)] }), ['soon', 'Contract closing today']);
  const cd = (o) => { const k = W.closingDate(J(o), T); return k && [k.kind, k.text]; };
  const listing = [d('listedOn', '2026-12-20'), d('estListingOn', '2026-12-18')];
  check('keyDate: in a deal a listing date ahead is never the date', [kd({ stage: 'In contract', dates: listing }), kd({ stage: 'Accepted offer', dates: listing.concat(d('ccOn', '2027-01-09')) })], [['soft', 'No closing date'], ['soon', 'Contract closing Jan 9, 2027']]);
  check('comingUp: nor is it coming up there', W.comingUp([J({ stage: 'In contract', dates: listing })], T, 14).soon, []);
  check('closingDate: due, today, was due (with its Errors line and without), none, whatever else is dated', [
    cd({ stage: 'In contract', dates: [d('boardInterviewOn', '2026-12-18'), d('ccOn', '2027-01-09')] }), cd({ stage: 'In contract', dates: [d('ccOn', T)] }),
    cd({ stage: 'In contract', match: [{ code: 'M34', values: { ccOn: '2026-12-01' } }] }), cd({ stage: 'In contract', dates: [d('ccOn', '2026-12-12')] }),
    cd({ stage: 'Accepted offer', dates: [d('boardInterviewOn', '2026-12-18')] })],
    [['soon', 'Contract closing Jan 9, 2027'], ['soon', 'Contract closing today'], ['late', 'Contract closing Dec 1, late'], ['soft', 'Closing was due Dec 12'], ['soft', 'No closing date']]);
  check('closingDate: outside a deal, and for a rental, it is keyDate', [cd({ stage: 'Prep', dates: [d('estListingOn', '2026-12-20')] }), cd({ type: 'rental', stage: 'In contract', dates: [d('ccOn', '2026-12-12')] })], [['soon', 'Est. listing Dec 20'], ['soft', 'No closing date']]);
  check('a development\'s step is said without the stray space of its Asana name', W.keyDate(W.devJob({ id: 'x', slug: 'x', label: 'X', overview: { open: [{ label: 'Permit Issuance ', on: '2027-06-12' }] } }, T), T).text, 'Next: Permit Issuance, Jun 12, 2027');
  check('keyDate: a Prep listing shows its estimated listing date', kd({ stage: 'Prep', dates: [d('estListingOn', '2026-12-20')] }), ['soon', 'Est. listing Dec 20']);
  check('keyDate: a Closing Date ahead is a data error, never the date', kd({ stage: 'In contract', dates: [d('closedOn', '2026-12-30')] }), ['soft', 'No closing date']);
  check('keyDate: an exclusive ending within 60 days counts', kd({ dates: [d('exclusiveExpiresOn', '2027-01-20')] }), ['soon', 'Exclusive expires Jan 20, 2027']);
  check('keyDate: an exclusive ending next year does not; the row says how long it has been live', kd({ dates: [d('listedOn', '2026-05-08'), d('exclusiveExpiresOn', '2027-06-01')] }), ['soft', 'Active since May 8']);
  check('keyDate: an exclusive that ended, with no Errors line (dismissed, or in a deal), is not the date', kd({ dates: [d('exclusiveExpiresOn', '2026-09-20')] }), null);
  const m9 = [{ code: 'M9', values: { exclusiveExpiresOn: '2026-09-20' } }];
  check('keyDate: an exclusive that ended on an Active listing (the Errors line M9) is late', kd({ match: m9, dates: [d('listedOn', '2026-05-08'), d('exclusiveExpiresOn', '2026-09-20')] }), ['late', 'Exclusive ended Sep 20']);
  { const u = W.comingUp([J({ name: 'Ex', match: m9 })], T, 14); check('comingUp: it is among the late ones, marked as ended', u.late.map(l => [l.job.name, l.label, l.on, l.ended]), [['Ex', 'Exclusive ended', '2026-09-20', true]]); }
  { const v = { exclusiveExpiresOn: '2026-12-01', lastSeen: '2026-12-10' };
    const [ended] = W.buildJobs({ properties: [{ id: 'q9', slug: 'q9', label: '9 Gone St - 1A', market: 'NYC', stage: 'Live', core: {}, match: { list: [{ code: 'M9', key: 'M9', text: 'x', values: v }], dismissed: { M9: { values: v, reason: 'signed' } } } }], pitches: [], devProjects: [], changes: [] }, '2026-12-28');
    check('offElliman: an ended exclusive answered on Errors still says the listing has left Elliman', [ended.match.length, /^Last seen on Elliman /.test(W.offElliman(ended))], [0, true]);
    const row = { id: 'q9', slug: 'q9', label: '9 Gone St', market: 'NJ', stage: 'Live', core: {}, dev_project_id: 'dq', match: { list: [{ code: 'M9', key: 'M9', text: 'x', values: v }], dismissed: { M9: { values: v, reason: 'signed' } } } };
    const [folded] = W.buildJobs({ properties: [row], pitches: [], devProjects: [{ id: 'dq', slug: 'dq', label: '9 Gone St', market: 'NJ', status: 'active', house_listing_id: 'q9', facts: {} }], changes: [] }, '2026-12-28').filter(j => j.type === 'development');
    check('offElliman: a development that shows its house says so too', /^Last seen on Elliman /.test(W.offElliman(folded)), true);
    const m = l => ({ list: [{ code: 'M9', key: 'M9', text: 'x', values: l }], dismissed: { M9: { values: v } } });
    check('an ended exclusive answered while off Elliman stays answered once it is back; a new end date asks again', [{ exclusiveExpiresOn: '2026-12-01' }, { exclusiveExpiresOn: '2026-12-20' }].map(l => [W.activeMatch(m(l)).length, MC.applyDismissed(m(l).list, m(l).dismissed).length]), [[0, 0], [1, 1]]); }
  check('offElliman: the sentence for the listing\'s page, from its Errors line', [W.offElliman(J({ match: [{ code: 'M44', values: { lastSeen: '2026-12-10' } }] })), W.offElliman(J({ match: [{ code: 'M44', values: { lastSeen: '2025-12-10' } }] })), W.offElliman(J({})), W.offElliman(null)],
    ['Last seen on Elliman Dec 10', 'Last seen on Elliman Dec 10, 2025', '', '']);
  check('lateDevs: only developments whose next step is overdue', W.lateDevs([J({ name: 'l', match: m9 }), J({ name: 'a', type: 'development', next: { overdue: true } }), J({ name: 'b', type: 'development', next: { overdue: false } }), J({ name: 'c', type: 'development' })]).map(j => j.name), ['a']);
  check('keyDate: a pitch says when it was pitched', kd({ type: 'pitch', stage: 'Pitch', pitchedOn: '2026-08-04' }), ['soft', 'Pitched Aug 4']);
  check('keyDate: a pitch still to come is not said as done', kd({ type: 'pitch', stage: 'Pitch', pitchedOn: '2026-12-30' }), ['soft', 'Pitch Dec 30']);
  check('keyDate: a lead with no pitch date', kd({ type: 'pitch', stage: 'Pitch' }), ['soft', 'Lead']);
  check('keyDate: a development\'s next step', kd({ type: 'development', next: { label: 'Permits / zoning', on: '2027-01-12', overdue: false } }), ['next', 'Next: Permits / zoning, Jan 12, 2027']);
  check('keyDate: an overdue step is late', kd({ type: 'development', next: { label: 'Construction', on: '2026-10-12', overdue: true } }), ['late', 'Next: Construction, Oct 12, overdue']);
  check('keyDate: a step with no date', kd({ type: 'development', next: { label: 'Renders', on: null } }), ['next', 'Next: Renders']);
  check('keyDate: a development with nothing next has no date', kd({ type: 'development' }), null);
  check('keyDate: no job', W.keyDate(null, T), null);

  const up = W.comingUp([
    J({ name: 'B', stage: 'In contract', dates: [d('ccOn', '2026-12-22'), d('boardInterviewOn', '2026-12-16')] }),
    J({ name: 'A', stage: 'In contract', match: [{ code: 'M34', values: { ccOn: '2026-12-01' } }] }),
    J({ name: 'Z', stage: 'In contract', match: [{ code: 'M34', values: { ccOn: '2026-11-16' } }] }),
    J({ name: 'Far', dates: [d('estListingOn', '2026-12-29')] }),
    J({ name: 'Dev late', type: 'development', next: { label: 'Construction', on: '2026-10-12', overdue: true } }),
    J({ name: 'Dev soon', type: 'development', next: { label: 'Permits', on: '2026-12-20', overdue: false } }),
    J({ name: 'Dev both', type: 'development', next: { label: 'Old step', on: '2026-10-12', overdue: true }, upcoming: { label: 'Certificate', on: '2026-12-21' } }),
    J({ name: 'Dev undated', type: 'development', next: { label: 'Renders', on: null } })
  ], T, 14);
  check('comingUp: late sales, oldest first', up.late.map(l => [l.job.name, l.on]), [['Z', '2026-11-16'], ['A', '2026-12-01']]);
  check('comingUp: overdue developments are counted apart, as one line', up.devLate.map(j => j.name), ['Dev late', 'Dev both']);
  check('comingUp: every date in the next 14 days, soonest first; later and undated ones left out',
    up.soon.map(l => [l.job.name, l.label, l.on]), [['B', 'Board interview', '2026-12-16'], ['Dev soon', 'Permits', '2026-12-20'], ['Dev both', 'Certificate', '2026-12-21'], ['B', 'Contract closing', '2026-12-22']]);
  check('comingUp: the last day of the window counts', W.comingUp([J({ name: 'E', dates: [d('ccOn', '2026-12-28')] })], T, 14).soon.length, 1);
  const pj = (stage, type) => J({ name: 'P', type: type || 'pitch', stage, pitchedOn: '2026-12-18', dates: [d('pitchedOn', '2026-12-18')] });
  check('comingUp: an open pitch still to come is among them', W.comingUp([pj('Pitch')], T, 14).soon.map(l => [l.job.name, l.label, l.on]), [['P', 'Pitch', '2026-12-18']]);
  check('comingUp: one lost, won or archived is not', W.comingUp([pj('Not won'), pj('Archived', 'listing'), pj('Prep', 'listing')], T, 14).soon, []);
  check('comingUp: nor one already held, or further off', W.comingUp([J({ name: 'P', type: 'pitch', stage: 'Pitch', dates: [d('pitchedOn', '2026-12-01')] }), J({ name: 'Q', type: 'pitch', stage: 'Pitch', dates: [d('pitchedOn', '2027-02-01')] })], T, 14).soon, []);
  check('a pitch in words: on the card with its weekday, on its row without', [W.aheadWords('Pitch', '2026-12-18', T, true), W.dateLine(pj('Pitch'), T, 14)], ['Pitch Fri, Dec 18', { text: 'Pitch Dec 18', tone: 'soon' }]);
  check('a pitch today', W.keyDate(J({ type: 'pitch', stage: 'Pitch', pitchedOn: T, dates: [d('pitchedOn', T)] }), T).text, 'Pitch today');
  check('comingUp: nothing in, nothing out', W.comingUp([], T), { late: [], devLate: [], soon: [] });
  check('fmtWeekday', W.fmtWeekday('2026-12-17'), 'Thu, Dec 17');

  const dev = (open) => W.devJob({ id: 'd', slug: 'd', label: 'D', overview: { open } }, T);
  check('a development\'s optional step is never what\'s next', dev([{ label: 'Demo/Launch Video (if applicable)', on: '2026-05-08' }, { label: 'Framing', on: '2026-12-20' }]).next.label, 'Framing');
}

/* a home for sale and for rent at once: each side of every condition */
{
  const NOW = '2026-10-20T12:00:00Z', ago = n => new Date(Date.parse(NOW) - n * 864e5).toISOString();
  const sale = o => Object.assign({ id: 'h1', kind: 'sale', side: 'list', stage: 'Live', asana: { section: '🟢 Active', fields: { 'Sale/Rent': 'For Sale or Rent' } } }, o);
  const rental = o => Object.assign({ property_id: 'h1', kind: 'rental', feed: 'featured', last_seen: ago(1), raw: { price: 4000, status: 'Active', listingUrl: 'https://www.elliman.com/listing/sample/1' } }, o);
  const is = (s, r) => W.alsoRent(sale(s), [rental(r)], NOW), yes = (s, r) => !!is(s, r);
  check('alsoRent: the rent, Elliman\'s word and the link', is(), { rent: 4000, status: 'Active', href: 'https://www.elliman.com/listing/sample/1', active: true, onRental: null });
  check('alsoRent: every open stage, and no other', ['Prep', 'Live', 'Accepted offer', 'In contract', 'Pitch', 'Sold', 'Rented', 'Off market', 'Archived'].filter(stage => yes({ stage })), ['Prep', 'Live', 'Accepted offer', 'In contract']);
  check('alsoRent: not a rental listing, not our own purchase', [yes({ kind: 'rental' }), yes({ side: 'buy' }), yes({ side: null })], [false, false, true]);
  check('alsoRent: only Elliman\'s live rental of this home', [yes({}, { kind: 'sale' }), yes({}, { feed: 'transactions' }), yes({}, { property_id: 'h2' }), yes({}, { property_id: null })], [false, false, false, false]);
  check('alsoRent: seen in the last 7 days', [yes({}, { last_seen: ago(7) }), yes({}, { last_seen: ago(7.01) }), yes({}, { last_seen: null })], [true, false, false]);
  check('alsoRent: two rentals, the one seen last', W.alsoRent(sale(), [rental({ last_seen: ago(3), raw: { price: 1 } }), rental()], NOW).rent, 4000);
  check('alsoRent: no rentals read, or no listing', [W.alsoRent(sale(), null, NOW), W.alsoRent(sale(), [], NOW), W.alsoRent(null, [rental()], NOW)], [null, null, null]);
  check('alsoRent: no price and an unsafe link are left out', is({}, { raw: { price: 0, status: 'Active', listingUrl: 'javascript:alert(1)' } }), { rent: null, status: 'Active', href: null, active: true, onRental: null });
  const link = u => is({}, { raw: { price: 4000, status: 'Active', listingUrl: u } }).href;
  check('alsoRent: only a link to www.elliman.com over https', ['http://www.elliman.com/x', 'https://example.com/x', 'https://www.elliman.com.example.com/x', 'https://www.elliman.com@example.com/x', 'https://elliman.com/x', null].map(link), [null, null, null, null, null, null]);
  check('alsoRent: a rental marked "Not ours" never counts', [yes({}, { ignored: true }), yes({}, { ignored: false })], [false, true]);
  const st = status => { const a = is({}, { raw: { price: 4000, status } }); return a && [a.status, a.active]; };
  check('alsoRent: active is for rent; under contract or pending is only listed; anything else is nothing', ['Active', 'ActiveUnderContract', 'Pending', 'Rented', 'Withdrawn', null].map(st), [['Active', true], ['Contract signed', false], ['Pending', false], null, null, null]);
  const word = r => W.alsoRentWord(sale(), r && [rental(Object.assign({ last_seen: new Date().toISOString() }, r))]);
  check('alsoRentWord: the words only while the rental is active', [word({}), word({ raw: { status: 'ActiveUnderContract' } }), word({ raw: { status: 'Pending' } }), word({ ignored: true }), word(null)], ['Also for rent', '', '', '', '']);
  const pair = (a, b) => W.alsoRent(sale(), [rental({ last_seen: ago(a[1]), raw: { status: a[0] } }), rental({ last_seen: ago(b[1]), raw: { status: b[0] } })], NOW).active;
  check('alsoRent: two in one read, the active one; else the one seen last', [pair(['Pending', 1], ['Active', 1]), pair(['Active', 1], ['Pending', 1]), pair(['Active', 3], ['Pending', 1])], [true, true, false]);
  const says = (stage, sr) => is({ stage, asana: { section: '🔵 Accepted Offer/Attorney Review', fields: { 'Sale/Rent': sr } } }).onRental;
  check('alsoRent: Asana\'s For Rent, and no other value', ['For Rent', 'For Sale', 'For Sale or Rent', 'Rent', null].map(x => says('Accepted offer', x)), ['offer', null, null, null, null]);
  check('alsoRent: ...and only at an accepted offer or in contract', ['Prep', 'Live', 'Accepted offer', 'In contract'].map(x => says(x, 'For Rent')), [null, null, 'offer', 'contract']);
  check('alsoRent: no Asana task at all', is({ stage: 'In contract', asana: null }).onRental, null);
  // the search reads that one column of Asana's fields, not all of them
  check('alsoRent: the search\'s own column says it too, and the search asks for it', [is({ stage: 'Accepted offer', asana: undefined, sale_rent: 'For Rent' }).onRental, /[,=]sale_rent:asana->fields->>Sale\/Rent[,&]/.test(require('fs').readFileSync(require('path').join(__dirname, '../assets/js/workspace-shell.js'), 'utf8'))], ['offer', true]);
  const dealJob = (stage, sr) => W.buildJobs({ properties: [{ id: 'h1', slug: 'h', label: 'H', kind: 'sale', stage, core: {}, asana: { fields: { 'Sale/Rent': sr } } }], pitches: [], devProjects: [], changes: [] }, TODAY)[0];
  check('alsoRentWord: a built job in a deal says when the deal is on the rental', [['Accepted offer', 'For Rent'], ['In contract', 'For Rent'], ['Accepted offer', 'For Sale'], ['Live', 'For Rent']].map(x => W.alsoRentWord(dealJob(x[0], x[1]), [rental({ last_seen: new Date().toISOString() })])), ['The offer is on the rental', 'The contract is on the rental', 'Also for rent', 'Also for rent']);
  const job = W.buildJobs({ properties: [{ id: 'h1', slug: 'h', label: 'H', kind: 'sale', stage: 'Live', core: {} }], pitches: [], devProjects: [], changes: [] }, TODAY)[0];
  check('alsoRent: a built job asks the same way as its row', !!W.alsoRent(job, [rental()], NOW), true);
  check('alsoRentPath: one listing, or all of them, never more than 200 and never one marked "Not ours"', [/property_id=eq\.h1&/.test(W.alsoRentPath('h1')), /property_id=not\.is\.null&/.test(W.alsoRentPath()), /limit=200$/.test(W.alsoRentPath()), /ignored=is\.false&/.test(W.alsoRentPath()), /select=[^&]*\bignored\b/.test(W.alsoRentPath())], [true, true, true, true, true]);
}

{
  const E = (u, o) => W.ellimanPage(Object.assign({ listingUrl: u, match: [] }, o)), good = 'https://www.elliman.com/newyorkcity/sale/x-9001';
  check('ellimanPage: a house in prep that isn\'t on Elliman yet has none: the link there is the sale it was bought in (s2)', [E(good, { stage: 'Prep', deId: null }), E(good, { stage: 'Prep', deId: '9001' }) === good, E(good, { stage: 'Live', deId: null }) === good], [null, true, true]);
  check('ellimanPage: its page; none in the old form, on another site, with no address, or once Elliman stopped showing it',
    [E(good), E('https://www.elliman.com/new-york-city/sales/detail/1-2-3'), E('https://elliman.com.example.org/x'), E('http://www.elliman.com/x'), E(null), W.ellimanPage(null), E(good, { match: [{ code: 'M44', values: { lastSeen: '2026-12-10' } }] })],
    [good, null, null, null, null, null, null]);
}

/* a building's unit Elliman has dropped: the recorded day, and never Active */
{
  const B = { id: 'b', facts: {} }, M = c => ({ list: [{ code: c, values: { lastSeen: '2026-12-04' } }] });
  check('droppedOn: a building\'s unit, by M44 or M9; never a house\'s home, a buyer\'s side, or one with no line',
    [W.droppedOn({ match: M('M44') }, B), W.droppedOn({ match: M('M9') }, B), W.droppedOn({ match: M('M44') }, { facts: { homes: 2 } }), W.droppedOn({ match: M('M44') }, { house_listing_id: 'x' }), W.droppedOn({ match: M('M44'), side: 'buy' }, B), W.droppedOn({ match: {} }, B), W.droppedOn({ match: M('M44') }, null)],
    ['2026-12-04', '2026-12-04', null, null, null, null, null]);
  check('stageShown: dropped while Live is Not on Elliman; any other stage is itself', [W.stageShown({ stage: 'Live', goneSince: '2026-12-04' }), W.stageShown({ stage: 'Live' }) === W.stageWord('Live'), W.stageShown({ stage: 'In contract', goneSince: '2026-12-04' }) === W.stageWord('In contract')], ['Not on Elliman', true, true]);
}
if (failures.length) {
  console.log(pass + ' passed, ' + failures.length + ' failed\n');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(1);
}
console.log(pass + ' passed');
