/* ============================================================
   Tests for assets/js/dev-milestones.js — automatic milestones and the six phases (new developments, 2026-12).

   Plain Node:  node scripts/test-dev-milestones.js
   ============================================================ */
'use strict';

const M = require('../assets/js/dev-milestones.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
const keys = o => Object.keys(o).sort();

/* ---------- fromHints ---------- */
const H = [
  { key: 'renders', date: '2026-04-28', approx: false, source: 'Asana: Receive Final Renderings', asanaGid: 'g1' },
  { key: 'renders', date: '2026-04-29', approx: false, source: 'Asana: Website Rendering Selection', asanaGid: 'g2' },
  { key: 'agreement', date: '2026-03-01', approx: true, asanaGid: 'g3' },
  { key: 'agreement', date: '2026-03-13', approx: false, asanaGid: 'g4' },
  { key: 'branding', date: null, approx: true, asanaGid: 'g5' }
];
const fh = M.fromHints(H);
check('hints: earliest firm date per key', fh.renders.on, '2026-04-28');
check('hints: keeps asanaGid for slips', fh.renders.asanaGid, 'g1');
check('hints: firm beats an earlier approx', [fh.agreement.on, !!fh.agreement.approx], ['2026-03-13', false]);
check('hints: null date skipped', 'branding' in fh, false);
check('hints: approx-only key is approx', M.fromHints([{ key: 'tco', date: '2026-01-01', approx: true, asanaGid: 'x' }]).tco.approx, true);

/* ---------- batch ticks: Casa-like ---------- */
const early = [
  { gid: 'e1', key: 'listingAgreement', name: 'Listing Agreement Finalized/Signed', dueOn: '2026-04-03', tickedOn: '2026-03-25' },
  { gid: 'e2', key: 'groundbreaking', name: 'Groundbreaking', dueOn: '2026-04-14', tickedOn: '2026-03-25' },
  { gid: 'e3', key: 'websiteLive', name: 'Deploy Website', dueOn: '2026-05-20', tickedOn: '2026-03-25' },
  { gid: 'e4', key: null, name: 'Order Table Cloth', dueOn: '2026-04-28', tickedOn: '2026-03-25' }
];
const bp = M.batchPassed(early, true);
check('batch: proof passes marketing keys only', keys(bp.entries), ['listingAgreement', 'websiteLive']);
check('batch: groundbreaking never proved by a listing', 'groundbreaking' in bp.entries, false);
check('batch: passed gids', bp.passedGids, ['e1', 'e3']);
check('batch: dated the tick day, approx, rule', [bp.entries.listingAgreement.on, bp.entries.listingAgreement.approx, bp.entries.listingAgreement.rule], ['2026-03-25', true, 'batch-passed']);
check('batch: no proof, nothing passes (M13 stays)', M.batchPassed(early, false), { entries: {}, passedGids: [] });

const tasks = [
  { gid: 'e1', name: 'Listing Agreement Finalized/Signed', dueOn: '2026-04-03', completed: true },
  { gid: 'e2', name: 'Groundbreaking', dueOn: '2026-04-14', completed: true },
  { gid: 'o1', name: 'Framing', dueOn: '2026-12-18', completed: false },
  { gid: 'o2', name: 'Unmapped thing', dueOn: '2026-01-01', completed: false }
];
const mapped = { e1: 'listingAgreement', e2: 'groundbreaking', o1: 'construction' };
check('next: without proof, the early tick stays open (today\'s wrong Next)', M.nextOf(tasks, mapped, ['e1', 'e2', 'e3']).name, 'Listing Agreement Finalized/Signed');
check('next: with proof, Next moves past Listing agreement but not groundbreaking',
  M.nextOf(tasks, mapped, ['e1', 'e2', 'e3'].filter(g => bp.passedGids.indexOf(g) === -1)).name, 'Groundbreaking');
check('next: nothing open → null', M.nextOf([{ gid: 'a', completed: true, dueOn: '2026-01-01' }], { a: 'tco' }, []), null);

const ae = M.asanaEntries([{ key: 'listingAgreement', date: '2026-03-13', approx: false, asanaGid: 'h1' }], early, true);
check('asana: a firm hint beats a batch-passed tick for the same key', [ae.entries.listingAgreement.on, ae.entries.listingAgreement.asanaGid], ['2026-03-13', 'h1']);
check('asana: other passed keys still added', 'websiteLive' in ae.entries, true);

/* ---------- merge ---------- */
const ssdg = { landClosed: { done: true, on: '2026-03-17', approx: true, evidence: 'ssdg:Purchase HUD' } };
let r = M.merge({}, 'SSDG', ssdg);
check('merge: adds a new entry with source and auto', [r.milestones.landClosed.source, r.milestones.landClosed.auto], ['SSDG', true]);
check('merge: reports the change', r.changed.map(c => c.key), ['landClosed']);
check('asana: a loose task never ticks a milestone; a project task does', Object.keys(M.asanaEntries([{ key: 'floorplans', date: '2026-04-21', rule: 'loose', source: 'Asana: Hyper-links not working on floorplans', asanaGid: 'l1' }, { key: 'renders', date: '2026-06-03', rule: 'task', source: 'Asana: Complete 3D Renderings', asanaGid: 't1' }], [], false).entries), ['renders']);
{
  // a loose entry written before this rule goes on the next Asana run
  const had = { floorplans: { done: true, on: '2026-04-21', source: 'Asana', auto: true, evidence: 'l1', asanaGid: 'l1' } };
  check('asana: an earlier loose tick is taken back on the next run', M.merge(had, 'Asana', {}).milestones.floorplans, undefined);
}
{
  // a milestone confirmed before 2026-12 (no auto, maybe no source) is Matt's word: no pass changes or removes it
  const legacy = { renders: { done: true, on: '2026-03-02', asanaGid: 'g7', confirmedBy: 'Matt Bloomfield', confirmedAt: '2026-03-03T00:00:00Z' } };
  const a = M.merge(legacy, 'Elliman', { renders: { done: true, on: '2026-01-01', source: 'Elliman', auto: true } });
  const b = M.merge(legacy, 'Asana', {});
  check('merge: a legacy confirmed entry is never overwritten or removed', [a.milestones.renders.on, a.changed.length, b.milestones.renders.on, b.changed.length], ['2026-03-02', 0, '2026-03-02', 0]);
}
let cur = r.milestones;

r = M.merge(cur, 'Asana', { landClosed: { done: true, on: '2026-03-16', evidence: 'g9', asanaGid: 'g9' } });
check('merge: a firm Asana date beats an approx SSDG one', [r.milestones.landClosed.source, r.milestones.landClosed.on], ['Asana', '2026-03-16']);
const withAsana = r.milestones;

r = M.merge(withAsana, 'SSDG', ssdg);
check('merge: SSDG never touches the Asana entry', r.milestones.landClosed.source, 'Asana');
check('merge: and reports nothing', r.changed, []);

r = M.merge(withAsana, 'Asana', {});
check('merge: Asana removes its own entry when the tick is gone', 'landClosed' in r.milestones, false);
r = M.merge(r.milestones, 'SSDG', ssdg);
check('merge: then SSDG fills it on its next pass', r.milestones.landClosed.source, 'SSDG');

r = M.merge({ architecturals: { done: true, on: '2026-01-05', approx: true, source: 'SSDG', auto: true, evidence: 'ssdg:A' } }, 'Asana', { renders: { done: true, on: '2026-02-01' } });
check('merge: an SSDG entry for a key Asana never had survives an Asana merge', r.milestones.architecturals.source, 'SSDG');

r = M.merge({ listedUnits: { done: true, on: '2026-05-01', approx: true, source: 'Elliman', auto: true } }, 'SSDG', { listedUnits: { done: true, on: '2026-04-01', approx: true } });
check('merge: equal accuracy, Elliman beats SSDG', r.milestones.listedUnits.source, 'Elliman');
r = M.merge({ listedUnits: { done: true, on: '2026-05-01', approx: true, source: 'Elliman', auto: true } }, 'Asana', { listedUnits: { done: true, on: '2026-05-22', approx: true } });
check('merge: equal accuracy, Asana beats Elliman', r.milestones.listedUnits.source, 'Asana');

const hand = { renders: { done: true, on: '2026-04-01', source: 'Matt', confirmedBy: 'Matt Bloomfield' } };
r = M.merge(hand, 'Asana', { renders: { done: true, on: '2026-04-28' } });
check('merge: a hand tick is never changed', r.milestones.renders, hand.renders);
r = M.merge(hand, 'Asana', {});
check('merge: nor removed', r.milestones.renders.source, 'Matt');

const off = { renders: { done: false, off: true, by: 'Matt Bloomfield', at: '2026-12-14' } };
r = M.merge(off, 'Asana', { renders: { done: true, on: '2026-04-28' } });
check('merge: a turned-down key is not refilled', r.milestones.renders, off.renders);
check('merge: off entry is not done', r.milestones.renders.done, false);

r = M.merge({ renders: { done: true, on: '2026-04-28', source: 'Asana', auto: true, asanaGid: 'g1' } }, 'Asana', { renders: { done: true, on: '2026-04-28', asanaGid: 'g1' } });
check('merge: no change, no change row', r.changed, []);

const prog = { permits: { done: false, inProgress: true, seen: '2026-12-10', evidence: 'ssdg:Variance Plan' } };
r = M.merge({}, 'SSDG', prog);
check('merge: an in-progress entry has no on', 'on' in r.milestones.permits, false);
r = M.merge(r.milestones, 'Asana', { permits: { done: true, on: '2026-12-12', asanaGid: 'p' } });
check('merge: a done entry beats in progress', r.milestones.permits.done, true);

/* ---------- Elliman ---------- */
check('elliman: both dates', keys(M.fromElliman({ listedOn: '2026-10-20', contractOn: '2026-11-02' })), ['contractsSales', 'listedUnits']);
check('elliman: none', M.fromElliman({ listedOn: null }), {});
{
  const e = M.fromElliman({ seen: 2, listed: 1, contract: 1, sold: 0, listedOn: null, contractOn: null });
  check('elliman: seen there with no known day: both done, neither with a day', [e.listedUnits.done, 'on' in e.listedUnits, e.contractsSales.done, 'on' in e.contractsSales], [true, false, true, false]);
  check('elliman: listed and nothing in contract: only the listing', keys(M.fromElliman({ seen: 1, listed: 1, contract: 0, sold: 0 })), ['listedUnits']);
  const dated = { listedUnits: { done: true, on: '2025-01-24', source: 'Asana', auto: true, evidence: 'g1' }, contractsSales: { done: true, on: '2026-05-28', source: 'Signed contract' } };
  check('elliman: a step with no day never replaces one that has a day, from Asana or by hand', M.merge(dated, 'Elliman', e).changed, []);
}

/* ---------- phases and the stage word ---------- */
const D = on => ({ done: true, on, source: 'Asana', auto: true });
const multiAll = { agreement: D('2026-01-01'), renders: D('2026-01-02'), finishes: D('2026-01-03'), floorplans: D('2026-01-04'),
  branding: D('2026-01-05'), listingAgreement: D('2026-01-06'), websiteLive: D('2026-01-07'), showingAssets: D('2026-01-08'),
  listedUnits: D('2026-01-09') };
const casa = { slug: 'casa-like', milestones: multiAll, facts: { kind: 'multi', units: 8 }, overview: { units: { total: 8, contract: 1, sold: 0 } } };
check('phases: multi with units left → Selling', M.stageWord(casa), 'Selling');
check('phases: Selling is in progress', M.phases(casa)[3].state, 'progress');
check('phases: Build not yet', M.phases(casa)[4].state, 'not');
check('phases: Selling done when no units are left', M.phases(Object.assign({}, casa, { overview: { units: { total: 8, contract: 3, sold: 5 } } }))[3].state, 'done');
check('phases: then the stage word is Build', M.stageWord(Object.assign({}, casa, { overview: { units: { total: 8, contract: 3, sold: 5 } } })), 'Build');

const hudOnly = { milestones: { landClosed: { done: true, on: '2026-02-26', approx: true, source: 'SSDG', auto: true } }, facts: { kind: 'sfh' } };
check('phases: sfh with the HUD only → Land & plans', M.stageWord(hudOnly), 'Land & plans');
check('phases: Land & plans in progress', M.phases(hudOnly)[0].state, 'progress');

const sold = { milestones: { landClosed: D('2026-09-10'), closedOut: D('2026-10-08') }, facts: { kind: 'sfh' } };
check('phases: marked Finished → Done, whatever was never filled in', [M.stageWord(Object.assign({}, casa, { status: 'finished' })), M.stageWord({ status: 'finished', milestones: {} })], ['Done', 'Done']);
check('phases: closed out → Done whatever is missing', M.stageWord(sold), 'Done');

const building = { milestones: { architecturals: D('2026-01-02'), groundbreaking: D('2026-08-17'), construction: { done: false, inProgress: true } }, facts: { kind: 'sfh' } };
check('phases: a house under construction is at Build, whatever older step was never ticked', M.stageWord(building), 'Build');
check('phases: Build stays Build until it is closed out', M.stageWord({ milestones: { groundbreaking: D('2026-01-01'), construction: D('2026-06-01'), tco: D('2026-07-01') }, facts: { kind: 'sfh' } }), 'Build');

const offReq = { milestones: { landClosed: D('2026-01-01'), architecturals: D('2026-01-02'), permits: { done: false, off: true } }, facts: { kind: 'sfh' } };
check('phases: an off key still holds its phase open', M.phases(offReq)[0].state, 'progress');

check('phases: nothing known → Not tracked yet', M.stageWord({ milestones: {} }), 'Not tracked yet');
check('phases: only an off entry → Not tracked yet', M.stageWord({ milestones: { renders: { done: false, off: true } } }), 'Not tracked yet');
check('phases: missing kind is multi', M.kindOf({ facts: {} }), 'multi');
check('phases: no units known, Selling done on a contract', M.phases({ milestones: { contractsSales: D('2026-06-01') }, facts: { kind: 'sfh' } })[3].state, 'done');
check('phases: a permit applied is progress, not done', M.phases({ milestones: { permits: { done: false, inProgress: true, seen: '2026-12-10' } }, facts: { kind: 'sfh' } })[0].state, 'progress');
check('phases: six of them', M.PHASES.map(p => p.name), ['Land & plans', 'Design', 'Launch', 'Selling', 'Build', 'Done']);

check('phases: a finished development has finished them all, whatever was never ticked (s1)', [M.phases({ status: 'finished', milestones: {} }).map(p => p.state), M.phases({ status: 'active', milestones: {} }).map(p => p.state)], [Array(6).fill('done'), Array(6).fill('not')]);
/* ---------- canBeLate: the one rule for late (P2-9) ---------- */
{ const m47 = v => ({ match: { list: [{ code: 'M47', key: 'M47', values: v }] } });
  check('late: an active development\'s steps, and one with no status yet', [{ status: 'active' }, {}, Object.assign({ status: 'active' }, m47({ lost: 'moved' }))].map(M.canBeLate), [true, true, true]);
  check('never late: paused, finished, archived, its Asana project deleted (as its page reads it, and as TJ\'s page is told), or nothing at all',
    [{ status: 'dormant' }, { status: 'finished' }, { status: 'active', archived_at: '2026-06-01' }, Object.assign({ status: 'active' }, m47({ lost: 'deleted' })), { status: 'active', gone: true }, null].map(M.canBeLate), [false, false, false, false, false, false]); }

if (failures.length) {
  console.log('FAIL ' + failures.length + ' of ' + (pass + failures.length));
  failures.forEach(f => console.log('  ✗ ' + f));
  process.exit(1);
}
console.log('ok ' + pass + ' checks (test-dev-milestones)');
