/* ============================================================
   WALKTHROUGH — the first-day tour (overhaul step 8).

   Numbered steps with a pointer to the thing each one is about. It starts by
   itself the first time someone opens a page (once per page, per VERSION; it
   counts as seen as soon as it shows, however it is left), and "Show me around" in the account menu brings it back.

     GVC_WALK.STEPS[page]        → [{ id, target, title, text, roles? }]
     GVC_WALK.start(page, who)   → shows the tour now; who = whoAmI() (roles filter steps)
     GVC_WALK.offer(page, who)   → starts it only if this person hasn't seen this VERSION
     GVC_WALK.missing(page, who) → ids of steps whose target isn't on the page
     GVC_WALK.has(page)          → this page has a tour

   KEEP IT CURRENT: when a page changes, change its steps here in the same
   commit. scripts/test-workspace.js and scripts/test-job-page.js fail when a
   step's target is gone (missing()). Bump VERSION when the steps change in a
   way people should see again; everyone then gets the new tour once.
   ============================================================ */
(function (global) {
  'use strict';
  var VERSION = 7;
  var EDITORS = ['owner', 'admin', 'ops'];   // who edits a job's facts and agents (stage 5, decision 43)

  var STEPS = {
    overview: [
      // optional: drawn only for some people (market buttons: every-state views and James; counts: not agents or the shared sign-in); missing() skips them
      { id: 'market', target: '#mkt', optional: true, title: 'Your market', text: 'Tap a state to see only that one. The first button shows them all.' },
      { id: 'counts', target: '#stats', optional: true, title: 'The counts', text: 'On the market, in contract, and jobs still missing a Drive folder or an Elliman match.' },
      { id: 'ownFirst', target: '#jobs', roles: ['team'], title: 'Your listings first', text: 'The listings you are an agent on come first. Click one to open its page.' },
      { id: 'jobs', target: '#jobs', roles: ['owner', 'admin', 'marketing', 'ops', 'shared'], title: 'Every job', text: 'Click a job to open its page: its facts, dates, marketing and notes.' },
      { id: 'search', target: '#wsSearch', title: 'Find a job', text: 'Type an address or a unit.' },
      { id: 'calendar', target: '.nav a[href$="calendar/"]', roles: ['owner', 'admin', 'marketing', 'ops', 'team'], title: 'Calendar', text: 'Our showings, open houses and other work dates, by market and agent. Open a row to read or add showing feedback.' },
      { id: 'calendarRead', target: '.nav a[href$="calendar/"]', roles: ['shared'], title: 'Calendar', text: 'Our showings, open houses and other work dates, by market and agent. Open a row to read it.' },
      { id: 'errors', target: '.nav a[href$="match/"]', roles: ['owner', 'admin', 'marketing', 'ops'], title: 'Errors', text: 'Where Asana, Drive and Elliman disagree. Each line says what to fix and where.' },
      { id: 'errorsOwn', target: '.nav a[href$="match/"]', roles: ['team'], title: 'Errors', text: 'Problems on your own listings: where Asana, Drive and Elliman disagree, and what to fix.' },
      { id: 'account', target: '#wsMe', title: 'Your account', text: 'Sign out here. "Show me around" brings this tour back.' }
    ],
    // a listing's page, in page order, top to bottom
    job: [
      { id: 'kit', target: '#kitHost', title: 'Marketing materials', text: 'Every piece for this job as a tile: whether it is made and up to date. Click a tile\'s name to open its file; the three dots on the tile (a row of buttons under it on a phone) hold its other buttons, such as Open and Copy Drive link.' },
      { id: 'stages', target: '.steps-wrap', title: 'Where it stands', text: 'The job\'s stages, with the date each one happened.' },
      { id: 'facts', target: '#factsHost', title: 'The facts', roles: EDITORS, text: 'Click a value to change it. Only the zip, the lot size and the agents go on to Asana; building facts change for every unit in the building.' },
      { id: 'sellers', target: '#sellersHost', title: 'Seller and attorney', roles: EDITORS, text: 'Type who is selling and who their attorney is, for New York listings. It shows on the Cheat Sheet and is never printed.' },
      { id: 'factsRead', target: '#factsHost', title: 'The facts', roles: ['marketing', 'team', 'shared'], text: 'Price, size and the rest, from Elliman, Asana and the team. To change one, ask Jonathan or your ops manager.' },
      { id: 'notes', target: '#logHost', title: 'Notes', roles: ['owner', 'admin', 'marketing', 'ops'], text: 'Add a note for the team. Every change made here is listed below it.' },
      { id: 'notesOwn', target: '#logHost', title: 'Notes', roles: ['team'], text: 'Add a note for the team.' },
      { id: 'notesRead', target: '#logHost', title: 'Notes', roles: ['shared'], text: 'The team\'s notes on this job.' }
    ],
    // the screen Cheat Sheet (stage 7): a step whose target isn't drawn (no listing picked yet, no seller block for the shared sign-in) is skipped
    cheat: [
      { id: 'search', target: '#csSearch', title: 'Find a listing', text: 'Type an address or a unit, then press Enter to open the first match, or pick one from the list.' },
      { id: 'closed', target: '#csClosedL', roles: ['owner', 'admin', 'marketing', 'ops'], title: 'Sold and archived', text: 'The list shows New York listings that are live now. Tick this to include the sold and archived ones.' },
      { id: 'sellers', target: '#csSellers', title: 'Seller and attorney', roles: ['owner', 'admin', 'marketing', 'ops', 'team'], text: 'Who is selling and who their attorney is. For the team to read on screen only: it is never printed.' },
      { id: 'jobLink', target: '#csJobLink', title: 'Change a fact', text: 'This page only reads. To change a fact, open the listing\'s job page.' },
      { id: 'print', target: '#csPrint', title: 'Print', text: 'Opens the one-page printed sheet for this listing.' }
    ],
    // a development's page: a step whose card this development doesn't have is skipped
    dev: [
      { id: 'overview', target: '#ovHost', title: 'The numbers', text: 'The budget at a glance: what was planned, what is spent, and where it is heading.' },
      { id: 'schedule', target: '#schedHost', title: 'Schedule', text: 'The build\'s dates from its schedule, and what is coming up next.' },
      { id: 'budget', target: '#budgetHost', title: 'Budget', text: 'Spent against estimate, line by line, from the budget sheet.' },
      { id: 'milestones', target: '#msHost', title: 'Milestones', text: 'The sales milestones, confirmed by Matt, with the day each one happened.' },
      { id: 'notes', target: '#logHost', title: 'Notes', roles: ['owner', 'admin', 'marketing', 'ops'], text: 'Add a note for the team. Every change made here is listed below it.' },
      { id: 'notesOwn', target: '#logHost', title: 'Notes', roles: ['team'], text: 'Add a note for the team.' },
      { id: 'notesRead', target: '#logHost', title: 'Notes', roles: ['shared'], text: 'The team\'s notes on this job.' }
    ]
  };

  var doc = global.document;
  var KEY = function (page) { return 'gvc.walk.' + page; };
  function seen(page) { try { return +global.localStorage.getItem(KEY(page)) >= VERSION; } catch (e) { return true; } }
  function mark(page) { try { global.localStorage.setItem(KEY(page), String(VERSION)); } catch (e) { /* no storage */ } }

  function forWho(page, who) {
    var role = who && who.role;
    return (STEPS[page] || []).filter(function (s) { return !s.roles || s.roles.indexOf(role) !== -1; });
  }
  function shown(el) { return !!(el && !el.hidden && el.getClientRects().length); }
  function missing(page, who) {
    return forWho(page, who).filter(function (s) { return !s.optional && !shown(doc.querySelector(s.target)); }).map(function (s) { return s.id; });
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
    var steps = forWho(page, who).filter(function (s) { return shown(doc.querySelector(s.target)); });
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
      var s = steps[i], el = doc.querySelector(s.target);
      unfold(el);
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      var r = el.getBoundingClientRect(), pad = 6, vw = global.innerWidth, vh = global.innerHeight;
      var top = Math.max(4, r.top - pad), left = Math.max(4, r.left - pad);
      var w = Math.min(vw - 8 - left, r.width + pad * 2), h = Math.min(vh - 8 - top, r.height + pad * 2);
      hole.style.cssText = 'top:' + top + 'px;left:' + left + 'px;width:' + w + 'px;height:' + h + 'px';
      layer.querySelector('.walk-n').textContent = i + 1;
      layer.querySelector('.walk-of').textContent = 'Step ' + (i + 1) + ' of ' + steps.length;
      tip.querySelector('h3').textContent = s.title;
      tip.querySelector('p').textContent = s.text;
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
      if (b.dataset.w === 'skip' || (b.dataset.w === 'next' && i === steps.length - 1)) return close(page);
      i += b.dataset.w === 'next' ? 1 : -1; paint();
    });
    onKey = function (e) {
      if (e.key === 'Escape') close(page);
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
    if (seen(page) || (global.navigator && global.navigator.webdriver) || !who || !who.role) return false;
    var started = start(page, who);
    if (started) mark(page);
    return started;
  }

  global.GVC_WALK = { VERSION: VERSION, STEPS: STEPS, start: start, offer: offer, missing: missing,
    has: function (page) { return !!STEPS[page]; } };
})(window);
