/* ============================================================
   WALKTHROUGH — the first-day tour (overhaul step 8).

   Numbered steps with a pointer to the thing each one is about. It starts by
   itself the first time someone opens a page: once per page, ever (it counts as seen as soon as it shows,
   however it is left). Skipping one tour turns every page's tour off for that person on that browser, and a
   new VERSION never brings a tour back by itself (Matt, 2026-12-14: "the tour pops up like 50% of the time but
   I've skipped it so many times already"). "Show me around" in the account menu always starts it.

     GVC_WALK.STEPS[page]        → [{ id, target, title, text, views?, can?, cannot?, page?, noPage? }]
     GVC_WALK.start(page, who)   → shows the tour now; who = whoAmI() (the person's view and capabilities filter steps)
     GVC_WALK.offer(page, who)   → starts it only if this person has never seen this page's tour and never skipped one
     GVC_WALK.missing(page, who) → ids of steps whose target isn't on the page
     GVC_WALK.steps(page, who)   → the steps this person gets (before the page's own missing targets are skipped)
     GVC_WALK.has(page)          → this page has a tour

   A step with no views, can or cannot is for everyone. views: ['owner','full','ops','agent','shared','site'] (GVC_SEES.of(who).view);
   a site lead (0041) has one screen and no steps at all, whatever a step's own views say;
   can / cannot: a GVC_SEES capability the person has / lacks; page / noPage: a page they may / may not open. The tour asks who-sees.js; it keeps no role list of its own.

   KEEP IT CURRENT: when a page changes, change its steps here in the same
   commit. scripts/test-workspace.js and scripts/test-job-page.js fail when a
   step's target is gone (missing()). VERSION is kept with each person's seen mark (which tour they saw);
   bumping it re-offers nothing.
   ============================================================ */
(function (global) {
  'use strict';
  var VERSION = 8;

  var STEPS = {
    overview: [
      // optional: an agent's phone opens on this box; it isn't shown on a computer
      { id: 'find', target: '#wsFind', views: ['agent'], optional: true, title: 'Search', noPage: 'newdev', text: 'Type an address or a building to find a listing.' },
      { id: 'findNear', target: '#wsFind', views: ['agent'], page: 'newdev', optional: true, title: 'Search', text: 'Type an address or a town to find a listing, and what is coming to market nearby.' },
      // optional: drawn only for some people (market buttons: every-state views and James); missing() skips them
      { id: 'market', target: '#mkt', phone: '#mktPickL', optional: true, title: 'Your market', text: 'Pick a state to see only that one. The first choice shows them all.' },
      { id: 'toMake', target: '#makeCard', optional: true, title: 'What to make next', text: 'Each listing\'s next piece, and whether its facts can go on it.' },
      { id: 'needs', target: '#needCard', title: 'Needs you', text: 'What is late, showings waiting for feedback, and what there is to fix. Click any of it to see more.' },
      { id: 'coming', target: '#upCard', title: 'Next two weeks', text: 'The dates ahead. Click one to open its listing.' },
      { id: 'ownFirst', target: '#jobs', views: ['agent'], title: 'Your listings first', text: 'The listings you are an agent on come first, then the team\'s, by stage. Each one shows its next date. Click one to open its page.' },
      { id: 'jobs', target: '#jobs', views: ['owner', 'full', 'ops', 'shared'], title: 'Every listing and development', text: 'Pick a stage above the list. Each one shows its next date, and how many things there are to fix. Click one to open its page.' },
      { id: 'search', target: '#wsSearch', phone: '#wsSearchBtn', views: ['owner', 'full', 'ops', 'shared'], title: 'Find a listing', text: 'Type an address or a unit.' },
      { id: 'searchOwn', target: '#wsSearch', views: ['agent'], optional: true, title: 'Find a listing', text: 'Type an address or a unit.' },   // not on a phone, where the search box at the top does this
      { id: 'newDev', target: '.nav a[href$="new-dev/"]', page: 'newdev', optional: true, title: 'New Dev', text: 'Every development: how far the build is, and how many homes are left.' },
      { id: 'cheat', target: '.nav a[href$="cheat-sheet/"]', phone: '.nav a[data-nav="more"]', optional: true, title: 'Cheat Sheet', text: 'A New York listing\'s facts and its building\'s rules on one page, for when a buyer asks.' },
      { id: 'calendar', target: '.nav a[href$="calendar/"]', views: ['owner', 'full', 'ops', 'agent'], title: 'Calendar', text: 'Showings and open houses first, with meetings one tap below. Open a row to read or add showing feedback.' },
      { id: 'calendarRead', target: '.nav a[href$="calendar/"]', views: ['shared'], title: 'Calendar', text: 'Showings and open houses first, with meetings one tap below. Open a row to read it.' },
      { id: 'errors', target: '.nav a[href$="match/"]', phone: '.nav a[data-nav="more"]', views: ['owner', 'full', 'ops'], title: 'Errors', text: 'Where Asana, Drive and Elliman disagree. Each line says what to fix and where.' },
      { id: 'account', target: '#wsMe', title: 'Your account', text: 'Sign out here. "Show me around" brings this tour back.' }
    ],
    // a listing's page, in page order, top to bottom
    job: [
      { id: 'stages', target: '#stagesCard', title: 'Where it stands', text: 'The stage it is in, since when, and what is next. All dates opens every date the deal has, done or planned.' },
      { id: 'kit', target: '#kitHost', title: 'Marketing', text: 'Every piece for this listing, one line each, and when it was made. Click a line to open its file or copy its Drive link.' },
      { id: 'facts', target: '#factsHost', title: 'The facts', can: 'editFacts', text: 'All facts opens the whole list, and Add a fact only the empty ones. Click a value to change it. The zip and the lot size go on to Asana too; building facts change for every unit in the building.' },
      { id: 'sellers', target: '#sellersHost', title: 'Seller and attorney', can: 'editSellers', text: 'Type who is selling and who their attorney is, for New York listings. It shows on the Cheat Sheet and is never printed.' },
      { id: 'factsRead', target: '#factsHost', title: 'The facts', cannot: 'editFacts', text: 'Price, size and the rest. All facts opens the whole list. To change one, ask Jonathan or your ops manager.' },
      { id: 'notes', target: '#logHost', title: 'Notes', views: ['owner', 'full', 'ops'], text: 'Add a note for the team. Every change made here is listed below it.' },
      { id: 'notesOwn', target: '#logHost', title: 'Notes', views: ['agent'], text: 'Add a note for the team.' },
      { id: 'notesRead', target: '#logHost', title: 'Notes', views: ['shared'], text: 'The team\'s notes on this page.' }
    ],
    // the screen Cheat Sheet (stage 7): a step whose target isn't drawn (no listing picked yet, no seller block for the shared sign-in) is skipped
    cheat: [
      { id: 'search', target: '#csSearch', title: 'Find a listing', text: 'Type an address or a unit, then press Enter to open the first match, or pick one from the list.' },
      { id: 'closed', target: '#csClosedL', views: ['owner', 'full', 'ops'], title: 'Sold and archived', text: 'The list shows New York listings that are live now. Tick this to include the sold and archived ones.' },
      { id: 'print', target: '#csPrint', title: 'Print', text: 'Opens the one-page printed sheet for this listing.' },
      { id: 'halves', target: '#csBar', title: 'Apartment and building', text: 'Two halves: this apartment\'s own numbers, and the building\'s costs, rules and keys, the same for every apartment in it. Tap one to jump to it.' },
      { id: 'sellers', target: '#csSellers', title: 'Seller and attorney', can: 'readSellers', text: 'Who is selling and who their attorney is. For the team to read on screen only: it is never printed.' },
      { id: 'jobLink', target: '#csJobLink', title: 'Change a fact', text: 'This page only reads. To change a fact, open the listing\'s own page.' }
    ],
    // a development's page: a step whose card this development doesn't have is skipped
    dev: [
      { id: 'overview', target: '#ovHost', title: 'Where the build is', text: 'What is late, in red, and the next steps with their days.' },
      // optional: drawn only for the people who see this development's leads, and once the counts are switched on (stage 11d)
      { id: 'leads', target: '#leadsCard', optional: true, views: ['owner', 'full', 'ops', 'agent'], title: 'Leads', text: 'How many people came in on their own in the last 30 days, and where from. It counts only the places we track.' },
      { id: 'schedule', target: '#schedHost', title: 'Schedule', text: 'The build by phase. Click a phase to see its steps, each with its date.' },
      { id: 'budget', target: '#budgetHost', title: 'Budget', text: 'What is spent of the estimate, with any line that is over first. All lines shows the rest.' },
      { id: 'facts', target: '#devCardHost', views: ['owner', 'full', 'ops'], title: 'Facts and milestones', text: 'Where it is, what it is and who is on it. All facts and milestones opens the rest, each with where it came from.' },
      { id: 'milestones', target: '#devCardHost', views: ['agent', 'shared'], title: 'Facts and milestones', text: 'Where it is and what it is. All facts and milestones opens the rest, with the day each step happened.' },
      { id: 'notes', target: '#logHost', title: 'Notes', views: ['owner', 'full', 'ops'], text: 'Add a note for the team. Every change made here is listed below it.' },
      { id: 'notesOwn', target: '#logHost', title: 'Notes', views: ['agent'], text: 'Add a note for the team.' },
      { id: 'notesRead', target: '#logHost', title: 'Notes', views: ['shared'], text: 'The team\'s notes on this page.' }
    ]
  };

  var doc = global.document;
  var KEY = function (page) { return 'gvc.walk.' + page; };
  var OFF = 'gvc.walk.off';   // set by Skip (or Escape): no page offers its tour again
  function seen(page) { try { return global.localStorage.getItem(OFF) != null || global.localStorage.getItem(KEY(page)) != null; } catch (e) { return true; } }
  function off() { try { global.localStorage.setItem(OFF, '1'); } catch (e) { /* no storage */ } }
  function mark(page) { try { global.localStorage.setItem(KEY(page), String(VERSION)); } catch (e) { /* no storage */ } }

  function forWho(page, who) {
    var S = global.GVC_SEES && who && who.role ? global.GVC_SEES.of(who) : null;
    if (S && S.view === 'site') return [];
    return (STEPS[page] || []).filter(function (s) {
      if (!s.views && !s.can && !s.cannot && !s.page && !s.noPage) return true;
      if (!S) return false;
      return (!s.views || s.views.indexOf(S.view) !== -1) && (!s.can || S.can(s.can)) && (!s.cannot || !S.can(s.cannot)) &&
        (!s.page || S.pageAllowed(s.page)) && (!s.noPage || !S.pageAllowed(s.noPage));
    });
  }
  function shown(el) { return !!(el && !el.hidden && el.getClientRects().length); }
  /* a step may name a phone's place for the same thing (`phone`); the first of its places on screen is the one */
  function find(s) {
    if (!doc.querySelector(s.target)) return null;   // not this person's (no Cheat Sheet, say): More is no place for it either
    return [].concat(s.target, s.phone || []).map(function (q) { return doc.querySelector(q); }).filter(shown)[0] || null;
  }
  function missing(page, who) {
    return forWho(page, who).filter(function (s) { return !s.optional && !find(s); }).map(function (s) { return s.id; });
  }

  var layer = null;
  var onKey = function () {}, onResize = function () {};
  // the window's listeners go with the tour, so a second "Show me around" never doubles them
  function close(page) {
    if (layer) { layer.remove(); layer = null; }
    doc.removeEventListener('keydown', onKey); global.removeEventListener('resize', onResize); mark(page);
  }
  // a folded card opens for its step (on screen only: the person's own folding is kept)
  function unfold(el) {
    var card = el.closest('.card.cz-shut') || el.querySelector(':scope > .card.cz-shut');
    if (!card) return;
    card.classList.remove('cz-shut');
    var b = card.querySelector(':scope > .cz-head .cz-btn');
    if (b) { b.setAttribute('aria-expanded', 'true'); b.title = 'Fold'; }
  }

  function start(page, who) {
    var steps = forWho(page, who).filter(find);
    if (!steps.length) return false;
    if (layer) close(page);
    layer = doc.createElement('div');
    layer.className = 'walk';
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-label', 'A quick tour');
    layer.innerHTML = '<div class="walk-hole"><span class="walk-n"></span></div>' +
      '<div class="walk-tip" role="document"><span class="walk-arrow"></span><div class="walk-of mono"></div><h3></h3><p></p>' +
      '<div class="walk-b"><button type="button" class="b sm ghost" data-w="skip">Skip the tour</button><span style="flex:1"></span>' +
      '<button type="button" class="b sm" data-w="back">Back</button><button type="button" class="b sm primary" data-w="next">Next</button></div></div>';
    doc.body.appendChild(layer);
    var i = 0;
    var hole = layer.querySelector('.walk-hole'), tip = layer.querySelector('.walk-tip'), arrow = layer.querySelector('.walk-arrow');
    function paint() {
      var s = steps[i], el = find(s);
      if (!el) return close(page);   // the window changed shape and the thing is gone
      unfold(el);
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      var r = el.getBoundingClientRect(), pad = 6, vw = global.innerWidth, vh = global.innerHeight;
      var top = Math.max(4, r.top - pad), left = Math.max(4, r.left - pad);
      var w = Math.min(vw - 8 - left, r.width + pad * 2), h = Math.min(vh - 8 - top, r.height + pad * 2);
      hole.style.cssText = 'top:' + top + 'px;left:' + left + 'px;width:' + w + 'px;height:' + h + 'px';
      layer.querySelector('.walk-n').textContent = i + 1;
      layer.querySelector('.walk-of').textContent = 'Step ' + (i + 1) + ' of ' + steps.length;
      tip.querySelector('h3').textContent = s.title;
      tip.querySelector('p').textContent = s.text + (el.matches('.nav a[data-nav="more"]') ? ' It is under More.' : '');
      layer.querySelector('[data-w=back]').hidden = i === 0;
      layer.querySelector('[data-w=next]').textContent = i === steps.length - 1 ? 'Done' : 'Next';
      // the tip under the target when it fits, else above; its arrow points at the target
      var tw = Math.min(340, vw - 32), th = tip.offsetHeight || 160;
      // a tall target (the job list) leaves no room either side: the tip sits inside it, at the window's foot, no arrow
      var below = top + h + 14 + th < vh, above = !below && top - th - 14 > 8;
      var tl = Math.min(Math.max(16, left + Math.min(w, 260) / 2 - 40), vw - tw - 16);
      var tt = below ? top + h + 14 : above ? top - th - 14 : vh - th - 16;
      tip.style.cssText = 'width:' + tw + 'px;left:' + tl + 'px;top:' + Math.max(8, Math.min(tt, vh - th - 8)) + 'px';
      tip.classList.toggle('above', above);
      arrow.hidden = !below && !above;
      arrow.style.left = Math.max(16, Math.min(tw - 28, left + Math.min(w, 260) / 2 - tl - 6)) + 'px';
      layer.querySelector('[data-w=next]').focus();
    }
    layer.addEventListener('click', function (e) {
      var b = e.target.closest('[data-w]'); if (!b) return;
      if (b.dataset.w === 'skip') off();
      if (b.dataset.w === 'skip' || (b.dataset.w === 'next' && i === steps.length - 1)) return close(page);
      i += b.dataset.w === 'next' ? 1 : -1; paint();
    });
    onKey = function (e) {
      if (e.key === 'Escape') { off(); close(page); }
      if (e.key === 'ArrowRight' && i < steps.length - 1) { i++; paint(); }
      if (e.key === 'ArrowLeft' && i > 0) { i--; paint(); }
    };
    doc.addEventListener('keydown', onKey);
    onResize = function () { if (layer) paint(); };
    global.addEventListener('resize', onResize);
    paint();
    return true;
  }

  // the first visit only, and never under a test browser (the page tests click through the page itself).
  // It counts as seen the moment it shows: someone who leaves mid-tour (opens a job, reloads, goes back)
  // must not get it again on every visit. "Show me around" still brings it back.
  function offer(page, who) {
    if (seen(page) || (global.navigator && global.navigator.webdriver) || !who || !who.role || who.preview) return false;   // never offered while the owner views as someone
    var started = start(page, who);
    if (started) mark(page);
    return started;
  }

  global.GVC_WALK = { VERSION: VERSION, STEPS: STEPS, steps: forWho, start: start, offer: offer, missing: missing,
    has: function (page) { return !!STEPS[page]; } };
})(window);
