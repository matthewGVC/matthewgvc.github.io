/* ============================================================
   Regression tests for assets/js/who-sees.js (stage 8, who sees what).
   Plain Node:  node scripts/test-who-sees.js
   One case per row and column of the plan's rule table.
   ============================================================ */
'use strict';

const { of } = require('../assets/js/who-sees.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const roster = [
  { id: 'katie-cook', name: 'Katie Cook', market: 'NYC' }, { id: 'john-gasdaska', name: 'John Gasdaska', market: '' },
  { id: 'marli-silver', name: 'Marli Silver', market: 'NJ' }, { id: 'nicole-melveney', name: 'Nicole Melveney', market: 'FL' },
  { id: 'ayuen-gai', name: 'Ayuen Gai', market: 'NYC' }, { id: 'james-huber', name: 'James Huber', market: 'NJ' },
  { id: 'karl-brisard', name: 'Karl Brisard', market: 'FL' }
];
const P = {
  matt: of({ name: 'Matt Bloomfield', role: 'owner' }, { roster }),
  jonathan: of({ name: 'Jonathan Conlon', role: 'admin', market: 'NYC' }, { roster }),
  sydney: of({ name: 'Sydney', role: 'marketing' }, { roster }),
  ayuen: of({ name: 'Ayuen Gai', role: 'ops', market: 'NYC' }, { roster }),
  james: of({ name: 'James Huber', role: 'ops', market: 'NJ', markets: ['NJ', 'FL'] }, { roster }),
  karl: of({ name: 'Karl Brisard', role: 'ops', market: 'FL' }, { roster }),
  katie: of({ name: 'Katie Cook', role: 'team', market: 'NYC' }, { roster }),
  john: of({ name: 'John Gasdaska', role: 'team', market: 'NYC' }, { roster }),
  marli: of({ name: 'Marli Silver', role: 'team', market: 'NJ' }, { roster }),
  nicole: of({ name: 'Nicole Melveney', role: 'team', market: 'FL' }, { roster }),
  shared: of({ name: 'GVC Team', role: 'shared' }, { roster }),
  nomarket: of({ name: 'Karen Conlon', role: 'team' }, { roster }),
  nullRole: of({ name: 'x@y.com', role: null }, { roster }),
  helper: of({ name: 'Helper', role: 'helper', market: 'NYC' }, { roster }),
  tj: of({ name: 'TJ Verdiglione', role: 'site', market: 'NJ', markets: ['NJ'] }, { roster }),
  unknown: of(null, { roster })
};

// sample built jobs, with the fields buildJobs really sets
const job = (o) => Object.assign({ agentIds: [], suggestedAgentIds: [], closed: false, devProjectId: null }, o);
const njListing = job({ id: 'a', type: 'listing', market: 'NJ', stage: 'Live', agentIds: ['marli-silver'] });
const flDev = job({ id: 'd', type: 'development', market: 'FL', stage: 'Listed units', archived: false });
const nycOff = job({ id: 'o', type: 'listing', market: 'NYC', stage: 'Off market', closed: true, agentIds: ['katie-cook'] });
const nycUnitOfFl = job({ id: 'u1', type: 'listing', market: 'NYC', stage: 'Live', devProjectId: 'd', agentIds: ['katie-cook'] });
const flUnitSold = job({ id: 'u2', type: 'listing', market: 'FL', stage: 'Sold', closed: true, devProjectId: 'd' });
const flUnitLive = job({ id: 'u3', type: 'listing', market: 'FL', stage: 'Live', devProjectId: 'd' });
const nycSold = job({ id: 's', type: 'listing', market: 'NYC', stage: 'Sold', closed: true, agentIds: ['katie-cook'] });
const notWon = job({ id: 'n', type: 'pitch', market: 'NYC', stage: 'Not won', outcome: 'not won', agentIds: ['katie-cook'] });
const nycLive = job({ id: 'l', type: 'listing', market: 'NYC', stage: 'In contract', agentIds: ['katie-cook'] });
const nycPitchSuggested = job({ id: 'p', type: 'pitch', market: 'NYC', stage: 'Pitch', suggestedAgentIds: ['katie-cook'] });
const archivedDev = job({ id: 'ad', type: 'development', market: 'FL', stage: 'Archived', archived: true });
const nycArchived = job({ id: 'ar', type: 'listing', market: 'NYC', stage: 'Archived', agentIds: ['katie-cook'] });
const all = [njListing, flDev, nycOff, nycUnitOfFl, flUnitSold, flUnitLive, nycSold, notWon, nycLive, nycPitchSuggested, archivedDev, nycArchived];
const ids = (who, fn) => all.filter(j => P[who][fn](j)).map(j => j.id);

// the test listing is in nobody's lists but the owner's; its own link still opens for the people of its market
const testHome = job({ id: 't', name: '1 Test St - 1A', type: 'listing', market: 'NYC', stage: 'Prep' }), nearly = job({ id: 't2', name: '1 Testament St', type: 'listing', market: 'NYC', stage: 'Prep' });
/* a phone's tabs: what sits under More (R: the redesign, 2026-12-28), always part of nav, and the More page for all but the site lead and nobody */
{
  const seen = { owner: { name: 'M', role: 'owner' }, admin: { name: 'J', role: 'admin' }, ops: { name: 'A', role: 'ops', market: 'NYC' }, fl: { name: 'K', role: 'ops', market: 'FL' }, agent: { name: 'C', role: 'team', market: 'NYC' }, both: { name: 'B', role: 'team', market: 'NYC', markets: ['NYC', 'FL'] }, shared: { name: 'T', role: 'shared' }, site: { name: 'S', role: 'site', market: 'NJ' }, none: null };
  const got = {}; Object.keys(seen).forEach(k => { const v = of(seen[k], { roster }); got[k] = [v.under, v.pageAllowed('more'), !v.under || (v.under.every(x => v.nav.includes(x)) && v.nav.length - v.under.length <= 4), v.nav.includes('more')]; });
  check('a phone: under More, at most four tabs beside it, More never in the menu', got, { owner: [['cheat', 'match', 'tools'], true, true, false], admin: [['cheat', 'match'], true, true, false], ops: [['cheat', 'match'], true, true, false], fl: [['match'], true, true, false],
    agent: [[], true, true, false], both: [[], true, true, false], shared: [[], true, true, false], site: [null, false, true, false], none: [null, false, true, false] });
}
check('test listing: in the owner\'s lists only', Object.keys(P).filter(n => P[n].inList(testHome)), ['matt']);
check('test listing: its own link still opens', [P.ayuen.inScope(testHome), P.jonathan.inScope(testHome)], [true, true]);
check('test listing: a street that only starts the same is a real one', P.ayuen.inList(nearly), true);

// views
check('view: owner', P.matt.view, 'owner');
check('view: admin', P.jonathan.view, 'full');
check('view: marketing', P.sydney.view, 'full');
check('view: ops', P.ayuen.view, 'ops');
check('view: team', P.katie.view, 'agent');
check('view: shared', P.shared.view, 'shared');
check('view: null role', P.nullRole.view, 'none');
check('view: helper role', P.helper.view, 'none');
check('view: site lead', P.tj.view, 'site');
check('view: no who at all', P.unknown.view, 'none');

// markets
check('markets: owner all', P.matt.markets, null);
check('markets: admin all, even with a market on its row', P.jonathan.markets, null);
check('markets: marketing all', P.sydney.markets, null);
check('markets: shared all', P.shared.markets, null);
check('markets: Ayuen NYC', P.ayuen.markets, ['NYC']);
check('markets: James NJ and FL', P.james.markets, ['NJ', 'FL']);
check('markets: Karl FL', P.karl.markets, ['FL']);
check('markets: agent own state', P.marli.markets, ['NJ']);
check('markets: team with no market is never widened', P.nomarket.markets, []);
check('markets: null role', P.nullRole.markets, []);
check('markets: helper', P.helper.markets, []);
check('markets: a site lead keeps his own state', [P.tj.markets, of({ name: 'x', role: 'site' }, { roster }).markets], [['NJ'], []]);

// side panel
const flag2 = (k, v) => Object.keys(P).filter(n => P[n][k].indexOf(v) !== -1);
const TABS = ['overview', 'resell', 'newdev', 'calendar', 'cheat', 'match'];
check('nav: owner', P.matt.nav, TABS.concat('tools'));
check('nav: admin has no Tools', P.jonathan.nav, TABS);
check('nav: marketing has no Tools', P.sydney.nav, TABS);
check('nav: Ayuen (NYC) has the Cheat Sheet', P.ayuen.nav, TABS);
check('nav: James (NJ, FL) has no Cheat Sheet', P.james.nav, ['overview', 'resell', 'newdev', 'calendar', 'match']);
check('nav: Karl (FL) has no Cheat Sheet', P.karl.nav, ['overview', 'resell', 'newdev', 'calendar', 'match']);
check('nav: Katie (NYC agent) has no Errors', P.katie.nav, ['overview', 'calendar', 'cheat']);
check('nav: John (NYC agent) has no Errors', P.john.nav, ['overview', 'calendar', 'cheat']);
check('nav: Marli (NJ agent) has New Dev (her own state\'s lines), no Cheat Sheet', P.marli.nav, ['overview', 'newdev', 'calendar']);
check('nav: Nicole M. (FL agent) has New Dev', P.nicole.nav, ['overview', 'newdev', 'calendar']);
check('nav: an agent in NJ and NYC has New Dev and the Cheat Sheet, an agent in NYC and FL too', [of({ name: 'X', role: 'team', markets: ['NYC', 'NJ'] }, { roster }).nav, of({ name: 'X', role: 'team', markets: ['FL', 'NYC'] }, { roster }).nav], [['overview', 'newdev', 'calendar', 'cheat'], ['overview', 'newdev', 'calendar', 'cheat']]);
check('nav: shared is Overview and Calendar', P.shared.nav, ['overview', 'calendar']);
check('nav: agent with no market has no Cheat Sheet', P.nomarket.nav, ['overview', 'calendar']);
check('nav: null role empty', P.nullRole.nav, []);
check('nav: helper empty', P.helper.nav, []);
check('nav: a site lead has the one tab, site; no one else has it in their nav', [P.tj.nav, flag2('nav', 'site')], [['site'], ['tj']]);

// pages
check('pages: ops include guide and job', [P.ayuen.pageAllowed('guide'), P.ayuen.pageAllowed('job')], [true, true]);
check('pages: owner, admin, marketing have guide', [P.matt, P.jonathan, P.sydney].map(w => w.pageAllowed('guide')), [true, true, true]);
check('pages: a New York agent has no guide, resell, newdev, tools', ['guide', 'resell', 'newdev', 'tools'].map(k => P.katie.pageAllowed(k)), [false, false, false, false]);
check('pages: an NJ or FL agent has newdev and nothing else new (no guide, resell, errors, tools)', [P.marli, P.nicole].map(w => ['newdev', 'guide', 'resell', 'match', 'tools'].map(k => w.pageAllowed(k))), [[true, false, false, false, false], [true, false, false, false, false]]);
check('pages: the shared sign-in and an agent with no market get no newdev', [P.shared.pageAllowed('newdev'), P.nomarket.pageAllowed('newdev')], [false, false]);
check('devStates: null for everyone but an agent; an agent\'s own NJ or FL markets, [] for New York or no market', ['matt', 'jonathan', 'sydney', 'ayuen', 'james', 'shared', 'nullRole', 'helper', 'katie', 'john', 'marli', 'nicole', 'nomarket'].map(n => P[n].devStates), [null, null, null, null, null, null, null, null, [], [], ['NJ'], ['FL'], []]);
// the land and the company behind a development are not for agents (Matt, 2026-12-22)
const STEPS = [
  { gid: 'a', name: 'Close on Property', section: '1. Purchase / Acquisition' }, { gid: 'a1', name: 'Boundary survey', parentGid: 'a', section: null },
  { gid: 'b', name: 'Disconnect utilities', section: '2. Planning' }, { gid: 'b1', name: 'Send HUD to the power company', parentGid: 'b' }, { gid: 'b2', name: 'Cap the gas line', parentGid: 'b' },
  { gid: 'c', name: 'Set up accounts', section: '2. Planning' }, { gid: 'c1', name: 'Setup Bank Account', parentGid: 'c' },
  { gid: 'd', name: 'Set up LLC for property', section: '3. Construction' }, { gid: 'e', name: 'Finish readiness check', section: '3. Construction' }, { gid: 'f', name: 'Framing', section: '3. Construction' }];
const gids = p => p.steps(STEPS).map(t => t.gid).join('');
check('steps: an agent sees no step about buying the land or setting up the company, nor what sits under one', [gids(P.marli), gids(P.nicole), gids(P.shared)], ['bb2ef', 'bb2ef', 'bb2ef']);
check('steps: everyone else sees every step', ['matt', 'jonathan', 'sydney', 'james', 'tj'].map(n => P[n].steps(STEPS).length), [10, 10, 10, 10, 10]);
{ // a section renamed in Asana must never bring the land steps back: one the rule doesn't know stays hidden (2027-01-01)
  const S = (gid, name, section, parentGid) => ({ gid, name, section: section || null, parentGid: parentGid || null }), see = (who, l) => P[who].steps(l).map(t => t.gid).join('');
  const DEEP = [S('g', 'Top', 'Construction'), S('p', 'Paperwork', null, 'g'), S('x', 'LLC', null, 'p')];
  check('a step is hidden when nothing under it is left, whatever the order they come in', [see('marli', DEEP), see('marli', DEEP.slice().reverse())], ['', '']);
  check('steps: the land section renamed stays hidden from an agent and the shared view, its parts too; ops see it', [1, 2, 3, 4, 5, 6].map(i => ['', '1. Land', 'Pre-Development', 'Closing', 'Construction Loan', 'Purchasing', 'Phase One'][i]).map(s => ['marli', 'shared', 'james'].map(w => see(w, [S('a', 'Close on the lot', s), S('b', 'Boundary survey', null, 'a'), S('c', 'Framing', '3. Construction')]))), Array(6).fill(['c', 'c', 'abc']));
  check('steps: every section the schedules use today still shows', ['2. Planning / Zoning / Design', '3. Construction', 'Construction', 'Post-Construction', '4. Post Construction', 'Advisory', 'Asset Generation', 'Ongoing', 'planning/zoning/design'].map(s => see('marli', [S('a', 'Framing', s), S('b', 'East wall', null, 'a')])), Array(9).fill('ab'));
  check('steps: one in no section, or under something the schedule doesn\'t have, is hidden', see('marli', [S('a', 'Framing'), S('b', 'Roof', null, 'zz'), S('c', 'Walls', '3. Construction')]), 'c');
  check('seesStep: an unknown section, a known one, none given', [P.marli.seesStep('Close', 'Land'), P.marli.seesStep('Framing', '3. Construction'), P.marli.seesStep('Framing'), P.james.seesStep('Close', 'Land')], [false, true, true, true]);
  check('devRows: an open step in an unknown section is never an agent\'s next', P.marli.devRows([{ id: 'd', overview: { open: [{ label: 'Close on the lot', section: '1. Land' }, { label: 'Framing', section: 'Construction' }] } }])[0].overview.open.map(x => x.label), ['Framing']);
}
check('steps: no schedule is no schedule', [P.marli.steps(null), P.matt.steps(null)], [[], null]);
check('seesStep: by name, or by its section', [P.marli.seesStep('Order checks'), P.marli.seesStep('Finish readiness check'), P.marli.seesStep('Close', 'Acquisition'), P.james.seesStep('Order checks')], [false, true, false, true]);
check('devRows: an open land purchase is never an agent\'s next milestone; a closed one, and everyone else\'s, stay', (() => { const at = d => [d.next_milestone && d.next_milestone.key, Object.keys(d.milestones)];
  const open = { next_milestone: { key: 'landClosed' }, milestones: { agreement: { done: true }, landClosed: { on: '2027-01-05' } } }, shut = { next_milestone: { key: 'permits' }, milestones: { landClosed: { done: true } } };
  const bought = { id: 'b', slug: 'b', name: '5 Made Up Lot', market: 'NJ', stage: 'Live', side: 'buy', devId: 'd' };
  check('our own purchase: no page and no list for an agent, both for ops', ['marli', 'james'].map(w => [P[w].seesDeal(bought), P[w].inScope(bought), P[w].inList(bought)]), [[false, false, false], [true, true, true]]);
  check('...and the same home for sale stays', P.marli.inScope(Object.assign({}, bought, { side: 'list' })), true);
  check('the land purchase is never named to an agent, and is to ops', [P.marli.seesMilestone('landClosed'), P.marli.seesMilestone('permits'), P.james.seesMilestone('landClosed')], [false, true, true]);
  return [at(P.marli.devRows([open])[0]), at(P.marli.devRows([shut])[0]), at(P.james.devRows([open])[0])]; })(), [[null, ['agreement']], ['permits', ['landClosed']], ['landClosed', ['agreement', 'landClosed']]]);
check('devRows: how many steps are done is never on an agent\'s row (land steps are in it); it stays for everyone else', [P.marli, P.james].map(w => !!w.devRows([{ id: 'd', overview: { steps: { done: 1, total: 2 } } }])[0].overview.steps), [false, true]);
check('devRows: a step marked as under a hidden one is left off an agent\'s row, and stays for everyone else', [P.marli, P.james].map(w => w.devRows([{ id: 'd', overview: { open: [{ label: 'File the paperwork', land: true }, { label: 'Framing' }] } }])[0].overview.open.length), [1, 2]);
check('devRows: an agent\'s next step skips the land steps, everyone else\'s list is untouched', (() => { const rows = [{ id: 'd', overview: { units: 1, open: [{ label: 'Close', section: 'Purchase' }, { label: 'Order checks' }, { label: 'Frame roof' }] } }, { id: 'e' }];
  return [P.marli.devRows(rows).map(d => d.overview && d.overview.open.map(x => x.label)), P.marli.devRows(rows)[0].overview.units, P.james.devRows(rows)[0].overview.open.length, P.marli.devRows(null)]; })(), [[['Frame roof'], undefined], 1, 3, []]);
check('devStates: a site lead has an empty list (null would mean every state)', P.tj.devStates, []);
check('devStates: an agent in several markets keeps only NJ and FL', of({ name: 'X', role: 'team', markets: ['NYC', 'FL', 'NJ'] }, { roster }).devStates, ['FL', 'NJ']);
check('an NJ or FL agent still has no archived toggle, Errors, tools or make', [P.marli, P.nicole].map(w => [w.archived, w.errors, w.tools, w.make, w.syncs]), [[false, 'none', false, false, false], [false, 'none', false, false, false]]);
check('pages: an agent has no Errors page, and the owner, admin, marketing and ops still do', [P.katie, P.marli, P.matt, P.jonathan, P.sydney, P.ayuen].map(w => w.pageAllowed('match')), [false, false, true, true, true, true]);
check('pages: agent has the job page', P.katie.pageAllowed('job'), true);
check('pages: Platforms we use for every person, never the shared sign-in or no role', [P.matt, P.jonathan, P.sydney, P.ayuen, P.katie, P.shared, P.nullRole].map(w => w.pageAllowed('platforms')), [true, true, true, true, true, false, false]);
check('pages: platforms is not a nav tab', P.matt.nav.indexOf('platforms'), -1);
check('pages: shared has job, no guide or errors', ['job', 'guide', 'match'].map(k => P.shared.pageAllowed(k)), [true, false, false]);
check('pages: Tools only for the owner', [P.matt, P.jonathan, P.sydney, P.ayuen, P.katie, P.shared].map(w => w.pageAllowed('tools')), [true, false, false, false, false, false]);
check('pages: Cheat Sheet page follows nav', [P.marli.pageAllowed('cheat'), P.katie.pageAllowed('cheat')], [false, true]);
check('pages: the building page (R2) is for exactly the views that have the Cheat Sheet, and is no one\'s nav tab', [P.matt, P.jonathan, P.sydney, P.ayuen, P.katie, P.john, P.marli, P.nicole, P.james, P.karl, P.shared, P.nomarket, P.nullRole, P.helper, P.tj].map(w => [w.pageAllowed('building'), w.nav.indexOf('cheat') !== -1, w.nav.indexOf('building')]),
  [[true, true, -1], [true, true, -1], [true, true, -1], [true, true, -1], [true, true, -1], [true, true, -1], [false, false, -1], [false, false, -1], [false, false, -1], [false, false, -1], [false, false, -1], [false, false, -1], [false, false, -1], [false, false, -1], [false, false, -1]]);
check('pages: an agent in NJ and NYC, or NYC and FL, has the building page', [of({ name: 'X', role: 'team', markets: ['NYC', 'NJ'] }, { roster }).pageAllowed('building'), of({ name: 'X', role: 'team', markets: ['FL', 'NYC'] }, { roster }).pageAllowed('building')], [true, true]);
check('pages: a site lead opens the site page and nothing else (no job, guide, platforms, add-place, overview, any nav tab)', [P.tj.pages, ['site', 'job', 'guide', 'platforms', 'add-place', 'overview', 'newdev', 'calendar', 'cheat', 'match', 'tools', 'resell'].map(k => P.tj.pageAllowed(k))], [['site'], [true].concat(Array(11).fill(false))]);
check('pages: the site page is for the owner, admin and ops by role; marketing (the admin\'s view), an agent, shared, the helper and no role have none',
  [P.matt, P.jonathan, P.sydney, P.ayuen, P.james, P.karl, P.katie, P.marli, P.shared, P.helper, P.nullRole, P.unknown].map(w => w.pageAllowed('site')), [true, true, false, true, true, true, false, false, false, false, false, false]);
check('pages: the site page is in no one\'s nav but a site lead\'s', [P.matt, P.jonathan, P.sydney, P.ayuen, P.katie, P.shared].map(w => w.nav.indexOf('site')), Array(6).fill(-1));
// R5: the track record, for everyone on the team; the deal sheets on the same page ask readDeals (the owner, an admin and ops managers)
const SEES_ = require('../assets/js/who-sees.js');
check('pages: the deals page is for the owner, an admin, ops, marketing and an agent; never the shared sign-in, the helper, a site lead, no role or an unknown one',
  [P.matt, P.jonathan, P.sydney, P.ayuen, P.james, P.karl, P.katie, P.marli, P.shared, P.helper, P.tj, P.nullRole, P.unknown, P.nomarket].map(w => w.pageAllowed('deals')), [true, true, true, true, true, true, true, true, false, false, false, false, false, true]);
check('pages: the deals page is in no one\'s nav', [P.matt, P.jonathan, P.sydney, P.ayuen, P.katie, P.shared, P.tj].map(w => w.nav.indexOf('deals')), Array(7).fill(-1));
check('pages: the deals page is open to exactly the people who can readTrack', [P.matt, P.jonathan, P.sydney, P.ayuen, P.james, P.karl, P.katie, P.marli, P.shared, P.helper, P.tj, P.nullRole, P.unknown].map(w => w.pageAllowed('deals') === w.can('readTrack')), Array(13).fill(true));
check('readDeals: the owner, an admin and an ops manager; never marketing, an agent, the shared sign-in, a site lead or the helper',
  ['owner', 'admin', 'ops', 'marketing', 'team', 'shared', 'site', 'helper'].map(role => SEES_.can({ role }, 'readDeals')), [true, true, true, false, false, false, false, false]);
check('readDeals, the previews: Jonathan and both ops managers; no agent and not the site lead (so View as an agent opens the track record and no deal sheet)',
  SEES_.PREVIEWS.map(p => [p.key, SEES_.can(p.who, 'readDeals'), SEES_.of(p.who, { roster }).pageAllowed('deals')].join()), ['admin,true,true', 'ops-nyc,true,true', 'ops-nj-fl,true,true', 'marketing,false,true', 'agent-nyc,false,true', 'agent-nj,false,true', 'agent-fl,false,true', 'site,false,false']);
check('pages: null role nothing', ['overview', 'job', 'guide'].map(k => P.nullRole.pageAllowed(k)), [false, false, false]);

// syncs, tools, make, archived, errors, budgets: owner-only and the rest
const flag = (k) => Object.keys(P).filter(n => !!P[n][k]);
check('syncs: Matt alone', flag('syncs'), ['matt']);
check('tools: Matt alone', flag('tools'), ['matt']);
check('make: Matt alone', flag('make'), ['matt']);
check('archived: owner, admin, marketing, ops', flag('archived'), ['matt', 'jonathan', 'sydney', 'ayuen', 'james', 'karl']);
check('a site lead has none of the owner-only or leads fields', [P.tj.syncs, P.tj.tools, P.tj.make, P.tj.archived, P.tj.budgets, P.tj.errors, P.tj.leads], [false, false, false, false, false, 'none', 'none']);
check('budgets: owner, admin, ops (not marketing, agents, shared)', flag('budgets'), ['matt', 'jonathan', 'ayuen', 'james', 'karl']);
check('errors: per view', ['matt', 'jonathan', 'sydney', 'ayuen', 'katie', 'shared', 'nullRole'].map(n => P[n].errors), ['all', 'all', 'all', 'markets', 'none', 'none', 'none']);

// isMine
check('isMine: listed agent', P.katie.isMine(nycLive), true);
check('isMine: suggested agent on a pitch', P.katie.isMine(nycPitchSuggested), true);
check('isMine: someone else\'s', P.katie.isMine(njListing), false);
check('isMine: agent the roster does not match has nothing', of({ name: 'Nobody', role: 'team', market: 'NYC' }, { roster }).isMine(nycLive), false);
check('isMine: shared has nothing', P.shared.isMine(nycLive), false);

// inScope (page access) and inList (lists), per person
const line0 = { id: 'x', market: 'NJ' };
check('inScope: Matt every job', ids('matt', 'inScope'), all.map(j => j.id));
check('inList: Matt every job', ids('matt', 'inList'), all.map(j => j.id));
check('inScope: Jonathan every job', ids('jonathan', 'inScope'), all.map(j => j.id));
check('inScope: Sydney every job', ids('sydney', 'inScope'), all.map(j => j.id));
check('inList: Ayuen own state, sold too, no FL unit; FL development row yes',
  ids('ayuen', 'inList'), ['d', 'o', 'u1', 's', 'n', 'l', 'p', 'ad', 'ar']);
check('inScope: Ayuen also opens the FL units', ids('ayuen', 'inScope'), ['d', 'o', 'u1', 'u2', 'u3', 's', 'n', 'l', 'p', 'ad', 'ar']);
check('inList: James sees NJ and FL, not NYC (the NYC unit of an FL development is not listed)',
  ids('james', 'inList'), ['a', 'd', 'u2', 'u3', 'ad']);
check('inScope: James opens every unit of a development, not NYC standalone', ids('james', 'inScope'), ['a', 'd', 'u1', 'u2', 'u3', 'ad']);
check('inList: Karl FL only plus the development', ids('karl', 'inList'), ['d', 'u2', 'u3', 'ad']);
check('inList: Katie live NYC and her own-state unit of the FL development; not the development (D155), no FL unit',
  ids('katie', 'inList'), ['u1', 'l', 'p']);
check('inScope: Katie opens the NYC unit of a development whatever its stage and the live FL ones too', ids('katie', 'inScope'), ['d', 'u1', 'u2', 'u3', 'l', 'p']);
check('inList: Katie\'s list has none of the FL development\'s FL units',
  all.filter(j => P.katie.inList(j) && j.devProjectId && j.market === 'FL').map(j => j.id), []);
check('inScope: a sold unit opens for an agent', P.katie.inScope(flUnitSold), true);
check('inList: a sold unit is not listed for an agent', P.katie.inList(flUnitSold), false);
check('inList: a sold unit in own state is not listed for Katie', P.katie.inList(job({ type: 'listing', market: 'NYC', stage: 'Sold', closed: true, devProjectId: 'd' })), false);
check('inScope: sold standalone NYC listing is false for an agent', P.katie.inScope(nycSold), false);
check('inList: sold standalone NYC listing is false for an agent', P.katie.inList(nycSold), false);
check('inList: Off market hidden from an agent', P.katie.inList(nycOff), false);
check('inList: Archived hidden from an agent', P.katie.inList(nycArchived), false);
check('inList: Not won hidden from an agent', P.katie.inList(notWon), false);
check('inList: a pitch an agent is only suggested on still lists', P.katie.inList(nycPitchSuggested), true);
check('inList: an archived development is hidden from an agent', P.katie.inList(archivedDev), false);
check('inList: Marli sees her NJ listing and not the FL development (D155)', ids('marli', 'inList'), ['a']);
// D155: an agent lists their own state's developments only, and a New York agent none; ops, marketing and the shared sign-in still list every state's
{
  const dev = (m) => job({ id: 'dev-' + m, type: 'development', market: m, status: 'active' });
  const seen = (w) => ['NYC', 'NJ', 'FL'].filter(m => w.inList(dev(m)));
  check('inList, developments: a New York agent none, a New Jersey agent NJ, a Florida agent FL', [seen(P.katie), seen(P.marli), seen(P.nicole)], [[], ['NJ'], ['FL']]);
  check('inList, developments: an agent in New York and Florida lists Florida\'s', seen(of({ name: 'X', role: 'team', markets: ['NYC', 'FL'] }, { roster })), ['FL']);
  check('inList, developments: everyone else as before', ['matt', 'jonathan', 'sydney', 'ayuen', 'james', 'karl', 'shared'].map(n => seen(P[n]).length), Array(7).fill(3));
  check('inList, developments: the view-as agents match', SEES_.PREVIEWS.filter(p => p.who.role === 'team').map(p => [p.key].concat(seen(of(p.who, { roster }))).join()), ['agent-nyc', 'agent-nj,NJ', 'agent-fl,FL']);
}
check('inList: Nicole sees the FL development and its live unit; not the sold unit', ids('nicole', 'inList'), ['d', 'u3']);
check('inList: John same as Katie', ids('john', 'inList'), ids('katie', 'inList'));
check('inList: shared sees every state, live only, no sold unit, no NYC-unit exclusion',
  ids('shared', 'inList'), ['a', 'd', 'u1', 'u3', 'l', 'p']);
check('inScope: shared opens a sold unit, not a sold standalone', [P.shared.inScope(flUnitSold), P.shared.inScope(nycSold)], [true, false]);
check('inList: a team member with no market lists nothing, developments included', ids('nomarket', 'inList'), []);
check('inScope: no-market team member opens development, any unit', ids('nomarket', 'inScope'), ['d', 'u1', 'u2', 'u3']);
check('inScope/inList: null role nothing', [ids('nullRole', 'inScope'), ids('nullRole', 'inList')], [[], []]);
check('inScope/inList: helper nothing', [ids('helper', 'inScope'), ids('helper', 'inList')], [[], []]);
check('inScope/inList: a site lead sees no job at all, whichever state', [ids('tj', 'inScope'), ids('tj', 'inList'), P.tj.isMine(nycLive), P.tj.isMine(njListing), P.tj.errorInScope(line0, njListing), P.tj.errorInScope(line0, null)], [[], [], false, false, false, false]);
check('inList: no job is false', [P.matt.inList(null), P.katie.inScope(undefined)], [false, false]);

// capabilities: every role, every capability (who-sees.js header names the migration behind each row)
const SEES = require('../assets/js/who-sees.js');
const CAP_ROLES = {
  editFacts: ['owner', 'admin', 'ops'], editAgents: ['owner', 'admin', 'ops'], editSellers: ['owner', 'admin', 'ops'],
  readSellers: ['owner', 'admin', 'marketing', 'ops', 'team'],
  editJob: ['owner'], makePieces: ['owner'], folders: ['owner', 'admin', 'ops'],
  fixErrors: ['owner', 'admin', 'marketing'], linkErrors: ['owner', 'admin', 'ops'],
  addNote: ['owner', 'admin', 'marketing', 'ops', 'team'],
  addFeedback: ['owner', 'admin', 'ops'], removeFeedback: ['owner'], calendarReview: ['owner'], seeUsage: ['owner'],
  leadWarnings: ['owner', 'admin', 'marketing'], editLeads: ['owner'], openLeads: ['owner', 'admin', 'ops'],
  markStage: ['owner', 'admin', 'ops'], fixOwnErrors: ['ops'],
  fixInAsana: ['owner', 'admin', 'ops'], startDev: ['owner', 'admin', 'ops'], noteVideo: ['owner', 'admin', 'marketing', 'ops', 'team'], markFiles: ['owner', 'admin', 'marketing', 'ops'], openPaperwork: ['owner', 'ops'], makeShowsheet: ['ops'], askPiece: ['owner', 'admin', 'marketing', 'ops', 'team'], workAsks: ['owner', 'admin', 'marketing'], tickSteps: ['owner', 'admin', 'ops'], editDevFacts: ['owner', 'admin', 'ops'],
  readClientDeals: ['team'], readDeals: ['owner', 'admin', 'ops'], readTrack: ['owner', 'admin', 'marketing', 'ops', 'team'], marketingHome: ['marketing']
};
const ROLES = ['owner', 'admin', 'marketing', 'ops', 'team', 'shared', 'helper', 'site', 'nonsense', null, undefined, ''];
check('capabilities: the list is exactly the one the pages ask for', Object.keys(SEES.CAPS).sort(), Object.keys(CAP_ROLES).sort());
for (const cap of Object.keys(CAP_ROLES)) {
  for (const role of ROLES) {
    const want = CAP_ROLES[cap].indexOf(role) !== -1;
    check('can(' + cap + '): ' + role + ' -> ' + want, [SEES.can({ role, market: 'NJ' }, cap), of({ name: 'x', role, market: 'NJ' }, { roster }).can(cap)], [want, want]);
  }
}
// where a listing's footage is and who OK'd its video: may_note_video() (0087) says the same
{
  const L = o => Object.assign({ id: 'x', market: 'NYC', stage: 'Live', core: { agentIds: ['katie-cook'] } }, o), yes = (row, house) => ['matt', 'jonathan', 'sydney', 'ayuen', 'james', 'katie', 'tj', 'shared', 'helper'].filter(k => P[k].mayNoteVideo(row, house));
  check('footage: a New York listing, its own agent', yes(L()), ['matt', 'jonathan', 'sydney', 'ayuen', 'katie']);
  check('footage: somebody else\'s, and one only suggested', [yes(L({ core: { agentIds: ['gary-kasparov'] } })), yes(L({ core: { suggestedAgentIds: ['katie-cook'] } })), yes(L({ core: null }))], [0, 1, 2].map(() => ['matt', 'jonathan', 'sydney', 'ayuen']));
  check('footage: closed, and another market\'s', [yes(L({ stage: 'Sold' })), yes(L({ market: 'NJ' }))], [['matt', 'jonathan', 'sydney', 'ayuen'], ['matt', 'jonathan', 'sydney', 'james']]);
  check('footage: a development\'s home in another market, its own agent', [yes(L({ market: 'NJ', dev_project_id: 'd' })), yes(L({ market: 'NJ' }), true)], [0, 1].map(() => ['matt', 'jonathan', 'sydney', 'james', 'katie']));
  check('footage: no listing', yes(null), []);
}
// R11: a folder is asked for in a market (may_ask_folder_for, 0055, says the same)
check('folders by market: the owner and an admin everywhere; an ops manager in their own markets only; marketing and an agent nowhere',
  [P.matt, P.jonathan, P.ayuen, P.james, P.karl, P.sydney, P.katie, P.tj, P.shared, P.helper].map(w => ['NYC', 'NJ', 'FL'].map(m => Number(w.can('folders', m))).join('')),
  ['111', '111', '100', '011', '001', '000', '000', '000', '000', '000']);
check('folders with no market named means in any market: yes for an ops manager with one, no for one with none', [P.james, P.karl, of({ name: 'x', role: 'ops' }, { roster }), of({ name: 'x', role: 'ops', markets: [] }, { roster }), P.matt].map(w => w.can('folders')), [true, true, false, false, true]);
check('folders on a listing that has no market: the owner and an admin only', [P.matt, P.jonathan, P.james].map(w => [w.can('folders', null), w.can('folders', '')]), [[true, true], [true, true], [false, false]]);
check('an ops manager with no market is not offered Add a property/building', of({ name: 'x', role: 'ops' }, { roster }).pageAllowed('add-place'), false);
// R12: a development is started in a market (may_start_dev, 0054, says the same)
check('starting a development, by market: the owner and an admin everywhere; an ops manager in their own markets; nobody else',
  [P.matt, P.jonathan, P.ayuen, P.james, P.karl, P.sydney, P.katie, P.marli, P.tj, P.shared, P.helper].map(w => ['NYC', 'NJ', 'FL'].map(m => Number(w.can('startDev', m))).join('')),
  ['111', '111', '100', '011', '001', '000', '000', '000', '000', '000', '000']);
check('a development\'s facts, by market: the same people (save_dev_fact, 0076)',
  [P.matt, P.jonathan, P.ayuen, P.james, P.karl, P.sydney, P.katie, P.marli, P.tj, P.shared, P.helper].map(w => ['NYC', 'NJ', 'FL'].map(m => Number(w.can('editDevFacts', m))).join('')),
  ['111', '111', '100', '011', '001', '000', '000', '000', '000', '000', '000']);
check('feedback and a showing, by market: the same people (guard_ops_market, 0059)',
  [P.matt, P.jonathan, P.ayuen, P.james, P.karl, P.sydney, P.katie, P.marli, P.tj, P.shared, P.helper].map(w => ['NYC', 'NJ', 'FL'].map(m => Number(w.can('addFeedback', m))).join('')),
  ['111', '111', '100', '011', '001', '000', '000', '000', '000', '000', '000']);
{ // GVC_CAL.canAdd on its own: a page with nothing on it
  const src = require('fs').readFileSync(require('path').join(__dirname, '../assets/js/calendar-page.js'), 'utf8'), a = src.indexOf('  function can(me, cap'), b = src.indexOf('  function canRemove(');
  const canAdd = new Function('global', src.slice(a, b) + '; return canAdd;')({ GVC_SEES: SEES }), ops = { me: { role: 'ops', market: 'NJ', markets: ['NJ', 'FL'] } }, own = { me: { role: 'owner' } };
  check('canAdd: an ops manager gets the box in their own markets only, by the listing\'s market, then the event\'s; the owner everywhere',
    [canAdd(ops, {}, { market: 'FL' }), canAdd(ops, {}, { market: 'NYC' }), canAdd(ops, { market: 'NYC' }, { market: 'NJ' }), canAdd(ops, { market: 'NYC' }), canAdd(ops, { market: 'NJ' }), canAdd(ops, {}), canAdd(own, { market: 'NYC' }, { market: 'NYC' })],
    [true, false, true, false, true, true, true]);
}
check('its page: the owner, an admin, and an ops manager with New Jersey or Florida; never marketing, an agent or a New York ops manager',
  [P.matt, P.jonathan, P.james, P.karl, P.ayuen, P.sydney, P.katie, P.marli, P.tj, P.shared, P.helper, P.nullRole].map(w => w.pageAllowed('start-dev')), [true, true, true, true, false, false, false, false, false, false, false, false]);
check('its page is in no one\'s nav', [P.matt, P.jonathan, P.james].map(w => w.nav.indexOf('start-dev')), [-1, -1, -1]);
check('a market never opens any other capability', [P.james.can('editFacts', 'NYC'), P.sydney.can('folders', 'NJ'), P.james.can('nope', 'NJ')], [true, false, false]);
check('can: nobody, or a capability that does not exist, is false', [SEES.can(null, 'editFacts'), SEES.can(undefined, 'folders'), SEES.can({ role: 'owner' }, 'nope'), SEES.can({ role: 'owner' }), P.unknown.can('editFacts'), P.matt.can('constructor')], [false, false, false, false, false, false]);
// R3 (0043): who may say a listing left the market, and ops' own Errors lines
check('markStage: the owner, an admin and an ops manager; never marketing, an agent, the shared sign-in or a site lead',
  ['owner', 'admin', 'ops', 'marketing', 'team', 'shared', 'site', 'helper'].map(role => SEES.can({ role }, 'markStage')), [true, true, true, false, false, false, false, false]);
check('markStage is the list of people who edit a listing (ask_stage names the same three roles: scripts/test-migrations.js)', SEES.CAPS.markStage, SEES.CAPS.editFacts);
check('fixOwnErrors is ops alone, and fixErrors is still owner, admin, marketing (an ops manager is not in it)', [SEES.CAPS.fixOwnErrors, SEES.CAPS.fixErrors, SEES.can({ role: 'ops' }, 'fixErrors')], [['ops'], ['owner', 'admin', 'marketing'], false]);
check('the previews: Jonathan and both ops managers may mark a stage, an agent and the site lead may not; only the ops managers have fixOwnErrors',
  SEES.PREVIEWS.map(p => [p.key, SEES.can(p.who, 'markStage'), SEES.can(p.who, 'fixOwnErrors')].join()), ['admin,true,false', 'ops-nyc,true,true', 'ops-nj-fl,true,true', 'marketing,false,false', 'agent-nyc,false,false', 'agent-nj,false,false', 'agent-fl,false,false', 'site,false,false']);
check('mayEdit (R9): the owner and an admin everywhere; an ops manager in their own markets only; nobody else, and nothing with no listing',
  [['owner'], ['admin'], ['ops', ['NYC']], ['ops', ['NJ', 'FL']], ['ops', null], ['marketing'], ['team', ['NYC']], ['shared'], ['site'], ['helper']].map(([role, markets]) => { const s = of({ name: 'x', role, markets }, { roster }); return [s.mayEdit({ market: 'NYC' }), s.mayEdit({ market: 'NJ' }), s.mayEdit({ market: null }), s.mayEdit(null)].map(Number).join(''); }),
  ['1110', '1110', '1000', '0100', '0000', '0000', '0000', '0000', '0000', '0000']);
check('can: the shared sign-in can do nothing', Object.keys(CAP_ROLES).map(c => P.shared.can(c)).filter(Boolean), []);
check('can: a person\'s state never widens what they may do', [P.james.can('folders'), P.nomarket.can('addNote'), P.nomarket.can('editFacts')], [true, true, false]);

// stage 11d: which developments' lead counts a person's cards may show
check('leads: all for owner, admin and marketing; open for ops; mine for an agent; none for shared, nobody and the helper',
  [P.matt, P.jonathan, P.sydney, P.ayuen, P.james, P.katie, P.nomarket, P.shared, P.nullRole, P.unknown, P.helper].map(w => w.leads), ['all', 'all', 'all', 'open', 'open', 'mine', 'mine', 'none', 'none', 'none', 'none']);
check('leads: the warning is owner, admin and marketing only; only the owner edits the list',
  [P.matt, P.jonathan, P.sydney, P.ayuen, P.katie, P.shared].map(w => [w.can('leadWarnings'), w.can('editLeads')].join()), ['true,true', 'true,false', 'true,false', 'false,false', 'false,false', 'false,false']);

// Add a property/building (workspace/add-place/, data-page add-place): only who may ask for a folder
check('pages: add-place is for the owner, admins and ops only', [P.matt, P.jonathan, P.sydney, P.ayuen, P.james, P.karl, P.katie, P.shared, P.nullRole, P.helper].map(w => w.pageAllowed('add-place')), [true, true, false, true, true, true, false, false, false, false]);
check('pages: add-place is not a nav tab', P.matt.nav.indexOf('add-place'), -1);

// events
const evSoldUnit = { id: 'e1', property_id: 'u2', market: 'FL' };
const evNjUntied = { id: 'e2', market: 'NJ', kind: 'other_work' };
const evNoMarket = { id: 'e3', market: null, kind: 'other_work' };
const evMissing = { id: 'e4', property_id: 'gone', market: 'NJ' };
check('event: sold unit false for agent and shared', [P.katie.eventInScope(evSoldUnit, flUnitSold), P.shared.eventInScope(evSoldUnit, flUnitSold)], [false, false]);
check('event: sold unit true for owner and for FL ops', [P.matt.eventInScope(evSoldUnit, flUnitSold), P.karl.eventInScope(evSoldUnit, flUnitSold)], [true, true]);
check('event: tied to a live NYC deal for Katie', P.katie.eventInScope({ property_id: 'l' }, nycLive), true);
check('event: tied to an NJ listing is hidden from Katie', P.katie.eventInScope({ property_id: 'a' }, njListing), false);
check('event: untied with a market follows markets (NJ)', [P.matt, P.marli, P.katie, P.james, P.ayuen, P.shared].map(w => w.eventInScope(evNjUntied, null)), [true, true, false, true, false, true]);
check('event: untied with no market only in every-state views', [P.matt, P.jonathan, P.sydney, P.shared, P.ayuen, P.james, P.katie, P.nomarket].map(w => w.eventInScope(evNoMarket, null)), [true, true, true, true, false, false, false, false]);
check('event: tied to a deal that is not found is hidden', [P.matt.eventInScope(evMissing, undefined), P.marli.eventInScope(evMissing, undefined)], [false, false]);
check('event: null role nothing', P.nullRole.eventInScope(evNjUntied, null), false);
check('event: a site lead sees no event, tied or not', [P.tj.eventInScope(evNjUntied, null), P.tj.eventInScope({ property_id: 'a' }, njListing)], [false, false]);

// Errors lines
const line = (o) => Object.assign({ id: 'x' }, o);
check('errors: no line is shown to an agent, on their own job or another\'s', [P.katie.errorInScope(line({}), njListing), P.marli.errorInScope(line({}), njListing), P.katie.errorInScope(line({}), nycLive)], [false, false, false]);
check('errors: an agent\'s own live job shows no line', P.katie.errorInScope(line({}), nycLive), false);
check('errors: a pitch the agent is suggested on shows no line', P.katie.errorInScope(line({}), nycPitchSuggested), false);
check('errors: a sold unit\'s line is false for agent and shared', [P.katie.errorInScope(line({}), flUnitSold), P.shared.errorInScope(line({}), flUnitSold)], [false, false]);
check('errors: ops see every line in their state', [P.ayuen.errorInScope(line({}), nycLive), P.ayuen.errorInScope(line({}), njListing), P.james.errorInScope(line({}), njListing)], [true, false, true]);
check('errors: owner, admin, marketing see all', [P.matt, P.jonathan, P.sydney].map(w => w.errorInScope(line({}), njListing)), [true, true, true]);
{
  const own = line({}), matts = line({ toMatt: true }), at = line({ fixAt: 'Matt' }), test = Object.assign({}, nycLive, { name: '1 Test St - 1A' });
  const each = (l, j) => [P.matt, P.jonathan, P.sydney, P.ayuen, P.james, P.katie].map(w => w.errorToFix(l, j));
  check('red count: a New York listing\'s line: not New Jersey\'s ops manager, not an agent', each(own, nycLive), [true, true, true, true, false, false]);
  check('red count: a line that is Matt\'s own counts for Matt alone', [each(matts, nycLive), each(at, nycLive)], [[true, false, false, false, false, false], [true, false, false, false, false, false]]);
  check('red count: a development\'s own line is Jonathan\'s, never an ops manager\'s', each(own, flDev), [true, true, true, false, false, false]);
  check('red count: a house folded into its development is its own ops manager\'s', each(line({ owner: { id: 'h', table: 'properties' } }), flDev).slice(3, 5), [false, true]);
  check('red count: the test listing counts for nobody, and is still listed for the owner', [P.matt.errorToFix(own, test), P.matt.errorInScope(own, test)], [false, true]);
  check('red count: no job, no count', P.matt.errorToFix(own, null), false);
}
check('errors: shared and null role none', [P.shared.errorInScope(line({}), nycLive), P.nullRole.errorInScope(line({}), nycLive)], [false, false]);
check('errors: loose line (no job) for owner', P.matt.errorInScope(line({ market: 'NJ' }), null), true);
check('errors: loose line only with the ops person\'s market', [P.james.errorInScope(line({ market: 'NJ' }), null), P.ayuen.errorInScope(line({ market: 'NJ' }), null), P.ayuen.errorInScope(line({}), null)], [true, false, false]);
check('errors: roster drift only in every-state views', [P.matt.errorInScope(line({ drift: true }), null), P.ayuen.errorInScope(line({ drift: true, market: 'NYC' }), null)], [true, false]);
check('errors: loose line never for an agent', P.katie.errorInScope(line({ market: 'NYC' }), null), false);

// Errors for another state's development: ops see every state's development lines (Matt, 2026-12-14)
check('errors: ops see every state\'s development lines (Ayuen NYC, Karl FL, James NJ+FL all see the FL development)',
  [P.ayuen.errorInScope(line({}), flDev), P.karl.errorInScope(line({}), flDev), P.james.errorInScope(line({}), flDev)], [true, true, true]);
check('errors: ops, a unit of a development: only in the unit\'s own state',
  [P.ayuen.errorInScope(line({}), flUnitLive), P.karl.errorInScope(line({}), flUnitLive), P.ayuen.errorInScope(line({}), nycUnitOfFl), P.karl.errorInScope(line({}), nycUnitOfFl)], [false, true, true, false]);
check('errors: owner, admin, marketing still see another state\'s development; an agent sees none',
  [P.matt, P.jonathan, P.sydney, P.katie].map(w => w.errorInScope(line({}), flDev)), [true, true, true, false]);
check('errors: an agent\'s own unit of a development shows no line', P.katie.errorInScope(line({}), nycUnitOfFl), false);

// a won pitch is not live work: opened by link it is closed to agents and shared, whatever its listing's stage
const wonPitch = job({ id: 'w', type: 'pitch', market: 'NYC', stage: 'Pitch', outcome: 'won', agentIds: ['katie-cook'] });
const wonById = job({ id: 'w2', type: 'pitch', market: 'NYC', stage: 'Pitch', won_property_id: 'l', agentIds: ['katie-cook'] });
{ const on = (a, s, id) => SEES.onListing({ agentIds: a, suggestedAgentIds: s }, id);
  check('whose listing to add to: the confirmed; the suggested only while nobody is confirmed; no id or no listing is nobody',
    [on(['a'], ['b'], 'a'), on(['a'], ['b'], 'b'), on([], ['b'], 'b'), on(null, ['b'], 'b'), on(undefined, undefined, 'b'), on([], ['b'], null), SEES.onListing(null, 'b')], [true, false, true, true, false, false, false]);
  check('onListing: a list that isn\'t one names nobody', [on(null, 'xbx', 'b'), on('abc', ['b'], 'b'), on({}, ['b'], 'b'), on('b', null, 'b'), on('', ['b'], 'b')], [false, false, false, false, false]);
  const st = (a, s, stage) => SEES.onListing({ agentIds: a, suggestedAgentIds: s, stage }, 'b');
  check('a suggested agent adds to an open listing only; a confirmed one as before, whatever its stage',
    [['Prep', 'Live', 'In contract', 'Archived', 'Off market', 'Not won', 'Sold', 'Rented', null].map(x => st([], ['b'], x)), st(['b'], [], 'Sold')], [[true, true, true, false, false, false, false, false, false], true]); }
check('won pitch: not live', [require('../assets/js/who-sees.js').isLive(wonPitch), require('../assets/js/who-sees.js').isLive(wonById), require('../assets/js/who-sees.js').isLive(nycPitchSuggested)], [false, false, true]);
check('won pitch: inScope false for an agent and shared, true for owner and ops',
  [P.katie.inScope(wonPitch), P.shared.inScope(wonPitch), P.matt.inScope(wonPitch), P.ayuen.inScope(wonPitch), P.katie.inScope(wonById)], [false, false, true, true, false]);
check('won pitch: not listed for an agent', P.katie.inList(wonPitch), false);
// a won pitch whose listing isn't staged: still not live for agents and shared, listed for owner and ops
const wonUnstaged = job({ id: 'w3', type: 'pitch', market: 'NYC', stage: null, outcome: 'won', won_property_id: 'l9', agentIds: ['katie-cook'] });
check('won pitch, listing not staged: not live; listed for owner and ops only',
  [require('../assets/js/who-sees.js').isLive(wonUnstaged), P.katie.inList(wonUnstaged), P.shared.inList(wonUnstaged), P.matt.inList(wonUnstaged), P.ayuen.inList(wonUnstaged)], [false, false, false, true, true]);

// suggestedAgentIds alone does not make a job "mine" for the wrong person
check('isMine: a different agent is not on it', P.marli.isMine(nycPitchSuggested), false);

// "View as" (the owner's preview list): every person is a real roster name, every role one of() knows, keys unique
{
  const vm = require('vm'), fs = require('fs'), path = require('path');
  const win = { document: {} }; win.window = win;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'roster.js'), 'utf8'), win);
  const names = win.GVC_ROSTER.map(p => p.name);
  const PREVIEWS = require('../assets/js/who-sees.js').PREVIEWS || [];
  check('view as: eight people to view as, with these keys, in this order', PREVIEWS.map(x => x.key), ['admin', 'ops-nyc', 'ops-nj-fl', 'marketing', 'agent-nyc', 'agent-nj', 'agent-fl', 'site']);
  check('view as: the keys are all different', new Set(PREVIEWS.map(x => x.key)).size, PREVIEWS.length);
  // marketing is not an agent, so Sydney alone has no roster row
  check('view as: every person but marketing is a name on the team roster', PREVIEWS.filter(x => x.key !== 'marketing' && names.indexOf(x.who && x.who.name) === -1).map(x => x.key), []);
  check('view as: the label is the person\'s name, and each has a plain note', PREVIEWS.filter(x => x.label !== x.who.name || !x.note || typeof x.note !== 'string').map(x => x.key), []);
  check('view as: every person has name, initials, role, market and markets', PREVIEWS.filter(x => !x.who.name || !x.who.initials || !x.who.role || !('market' in x.who) || !('markets' in x.who)).map(x => x.key), []);
  check('view as: the initials are the name\'s own', PREVIEWS.filter(x => x.who.initials !== x.who.name.split(' ').map(w => w[0]).join('')).map(x => x.key), []);
  check('view as: every role is one the rules know (a real view and a side panel, never "none")',
    PREVIEWS.filter(x => { const w = of(x.who, { roster: win.GVC_ROSTER }); return !w.nav.length || !w.inList; }).map(x => x.key), []);
  check('view as: TJ is the site lead, a roster name, NJ only', PREVIEWS.filter(x => x.key === 'site').map(x => [x.label, x.note, x.who.role, x.who.markets]), [['TJ Verdiglione', 'site lead', 'site', ['NJ']]]);
  check('marketingHome: marketing alone, and Sydney\'s preview has it', [['owner', 'admin', 'marketing', 'ops', 'team', 'shared', 'site', 'helper', undefined].filter(role => of({ role }).can('marketingHome')), PREVIEWS.filter(x => of(x.who, { roster: win.GVC_ROSTER }).can('marketingHome')).map(x => x.key)], [['marketing'], ['marketing']]);
  check('view as: the owner is not among the people to view as', PREVIEWS.filter(x => x.who.role === 'owner' || x.who.role === 'shared').map(x => x.key), []);
  check('view as: each person is on their own roster row (so "your listings" are theirs)', PREVIEWS.filter(x => x.who.role === 'team' && !of(x.who, { roster: win.GVC_ROSTER }).isMine({ agentIds: [win.GVC_ROSTER.filter(p => p.name === x.who.name)[0].id] })).map(x => x.key), []);
}

/* a development home that is a listing of its own (D169): an ops manager elsewhere keeps it, as they had it as a development */
{
  const home = o => job(Object.assign({ id: 'h619', type: 'listing', market: 'NJ', stage: 'Live', devProjectId: 'dB', ownListing: true, match: [] }, o));
  const who = ['matt', 'jonathan', 'sydney', 'ayuen', 'james', 'marli', 'katie', 'nicole', 'shared', 'tj'], of = f => who.filter(w => f(P[w]));
  check('a listed home: listed by the every-state views, every ops manager, and its own state\'s agents', of(p => p.inList(home())), ['matt', 'jonathan', 'sydney', 'ayuen', 'james', 'marli', 'shared']);
  check('a unit that is not its own listing is still cut for an ops manager elsewhere', P.ayuen.inList(home({ ownListing: false })), false);
  check('inState: the person\'s own states only', of(p => p.inState(home())), ['matt', 'jonathan', 'sydney', 'james', 'marli', 'shared']);
  check('a sold home: not listed for an agent, still for ops', [P.marli.inList(home({ stage: 'Sold', closed: true })), P.ayuen.inList(home({ stage: 'Sold', closed: true }))], [false, true]);
  check('its Errors lines follow the list', of(p => p.errorInScope(line({}), home())), ['matt', 'jonathan', 'sydney', 'ayuen', 'james']);
  check('a showing at it shows only in its own state', of(p => p.eventInScope({ property_id: 'h619' }, home())), ['matt', 'jonathan', 'sydney', 'james', 'marli', 'shared']);
}

// opening the paperwork folders (Matt, 2026-12-31): Matt, and the ops manager of that market, nobody else
['matt', 'ayuen', 'james', 'karl', 'jonathan', 'sydney', 'katie', 'shared', 'tj', 'helper', 'nullRole', 'unknown'].forEach(k => check('paperwork: ' + k, ['NYC', 'NJ', 'FL', null].filter(m => P[k].mayOpenPaperwork({ id: 'x', market: m })),
  { matt: ['NYC', 'NJ', 'FL'], ayuen: ['NYC'], james: ['NJ', 'FL'], karl: ['FL'] }[k] || []));
check('paperwork: an ops manager with no market of their own gets none', ['NYC', 'NJ', 'FL'].filter(m => of({ name: 'x', role: 'ops' }, { roster }).mayOpenPaperwork({ id: 'x', market: m })), []);

if (failures.length) {
  console.error('FAIL ' + failures.length + ' of ' + (pass + failures.length));
  failures.forEach(f => console.error('  - ' + f));
  process.exit(1);
}
console.log('OK ' + pass + ' checks');
