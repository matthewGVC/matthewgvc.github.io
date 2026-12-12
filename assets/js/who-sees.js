/* ============================================================
   WHO SEES WHAT (stage 8) — the one place that says what each person sees.

   Every page asks this file; no page tests a role for these rules itself.
   Pure (no page, no network), so `node scripts/test-who-sees.js` checks it.

     GVC_SEES.of(who, opts)   who = whoAmI()'s answer { name, role, market, markets }.
                              opts.roster stands in for GVC_ROSTER (tests).
   returns
     view      'owner' | 'full' (admin, marketing) | 'ops' | 'agent' (team) | 'shared' | 'none'
     markets   null = every state (owner, admin, marketing, shared only); [] = none
     nav       side-panel tab ids: overview resell newdev calendar cheat match tools
     pages     page keys the person may open: nav ids plus job and guide
     pageAllowed(key), syncs, tools, make, archived, budgets,
     errors    'all' | 'markets' | 'mine' | 'none'
     isMine(job), inScope(job) (page access), inList(job) (every list, count, search),
     eventInScope(ev, job), errorInScope(line, job)

   Every rule is the owner's own answer (docs/superpowers/plans/2026-12-11-stage-8-who-sees-what.md).
   An unknown or missing role sees nothing (view 'none'), never everything.
   ============================================================ */
(function (global, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else global.GVC_SEES = factory();
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var VIEW = { owner: 'owner', admin: 'full', marketing: 'full', ops: 'ops', team: 'agent', shared: 'shared' };
  var NOT_LIVE = ['Archived', 'Off market', 'Not won', 'Sold', 'Rented'];

  function has(list, x) { return !!list && list.indexOf(x) !== -1; }

  /* a development's own job is live unless archived; a listing or pitch unless closed, Archived, Off market or Not won.
     A pitch that was won has become its listing (buildJobs gives it outcome 'won'): opened by link it is not live work,
     whatever its listing's stage, so an agent's or the shared view never reaches it that way. */
  function isLive(job) {
    if (!job) return false;
    if (job.outcome === 'won' || job.wonPropertyId || job.won_property_id) return false;
    return !job.closed && !job.archived && !has(NOT_LIVE, job.stage);
  }

  function marketsOf(who, view) {
    if (view === 'owner' || view === 'full' || view === 'shared') return null;
    if (view === 'none') return [];
    if (who.markets && who.markets.length) return who.markets.slice();
    return who.market ? [who.market] : [];
  }

  function of(who, opts) {
    who = who || {};
    var view = VIEW[who.role] || 'none';
    var none = view === 'none';
    var markets = marketsOf(who, view);
    var everyState = markets === null;
    var roster = (opts && opts.roster) || (typeof GVC_ROSTER !== 'undefined' ? GVC_ROSTER : []) || [];
    var narrow = view === 'agent' || view === 'shared';   // live deals only

    function marketOk(m) { return everyState || (!!m && has(markets, m)); }
    var nyc = everyState || has(markets, 'NYC');

    var nav = [];
    if (view === 'owner' || view === 'full' || view === 'ops') {
      nav = ['overview', 'resell', 'newdev', 'calendar'];
      if (nyc) nav.push('cheat');
      nav.push('match');
      if (view === 'owner') nav.push('tools');
    } else if (view === 'agent') {
      nav = ['overview', 'calendar'];
      if (nyc) nav.push('cheat');
      nav.push('match');
    } else if (view === 'shared') {
      nav = ['overview', 'calendar'];
    }

    var pages = nav.slice();
    if (!none) pages.push('job');
    if (view === 'owner' || view === 'full' || view === 'ops') pages.push('guide');

    var myId = null;
    if (view === 'agent' || view === 'ops' || view === 'owner' || view === 'full') {
      var me = roster.filter(function (p) { return p.name === who.name; })[0];
      myId = me ? me.id : null;
    }

    function isMine(job) {
      if (!myId || !job) return false;
      return has(job.agentIds, myId) || has(job.suggestedAgentIds, myId);
    }

    /* the Q1/Q4 exception: developments, and the units that belong to one, are reachable from every state */
    function exception(job) { return job.type === 'development' || !!job.devProjectId; }

    function inScope(job) {
      if (none || !job) return false;
      if (!marketOk(job.market) && !exception(job)) return false;
      if (narrow && !isLive(job) && !job.devProjectId) return false;
      return true;
    }

    function inList(job) {
      if (none || !job) return false;
      if (job.devProjectId && !marketOk(job.market)) return false;   // another state's unit shows on its development's own page
      if (!marketOk(job.market) && !exception(job)) return false;
      if (narrow && !isLive(job)) return false;
      return true;
    }

    function eventInScope(ev, job) {
      if (none || !ev) return false;
      if (job) return inList(job);
      if (ev.property_id || ev.propertyId) return false;   // tied to a deal that isn't there
      return everyState || marketOk(ev.market);
    }

    var errors = view === 'owner' || view === 'full' ? 'all' : view === 'ops' ? 'markets' : view === 'agent' ? 'mine' : 'none';

    /* OPEN QUESTION FOR MATT (asked 2026-12-12): does an ops manager see Errors lines for ANOTHER state's development
       (or one of its units)? Built as option A: no, an ops manager sees such a line only when that job's own market is
       one of theirs (Ayuen NYC: no FL development lines; Karl FL: yes). To flip it to "yes", set this to false. */
    var OPS_ERRORS_NEED_OWN_STATE_FOR_DEVELOPMENTS = true;

    function errorInScope(line, job) {
      if (errors === 'none' || !line) return false;
      if (job) {
        if (!inList(job)) return false;
        if (errors === 'mine') return isMine(job);
        if (errors === 'markets' && OPS_ERRORS_NEED_OWN_STATE_FOR_DEVELOPMENTS && exception(job) && !marketOk(job.market)) return false;
        return true;
      }
      if (errors === 'all') return true;
      if (errors === 'mine') return false;
      if (line.drift || line.kind === 'drift') return false;   // roster drift: every-state views only
      return marketOk(line.market);
    }

    return {
      view: view, markets: markets, nav: nav, pages: pages,
      pageAllowed: function (key) { return has(pages, key); },
      syncs: view === 'owner', tools: view === 'owner', make: view === 'owner',
      archived: view === 'owner' || view === 'full' || view === 'ops',
      errors: errors,
      budgets: view === 'owner' || who.role === 'admin' || view === 'ops',
      isMine: isMine, inScope: inScope, inList: inList, eventInScope: eventInScope, errorInScope: errorInScope
    };
  }

  return { of: of, isLive: isLive };
});
