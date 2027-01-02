/* ============================================================
   NEW DEV BOARD — every development at a glance (new-dev plan, A5; Matt 2026-12-14: "big picture
   goes for everyone that can see new devs").

     GVC_NEWDEV.mount(host)    → draws the board into host; a skeleton until the data arrives
     GVC_NEWDEV.devJob(row, job, today) → the job who-sees and the board read: buildJobs' job for the row, with what the board adds

   One row per development: name and town, a six-phase lifeline (Land & plans, Design, Launch, Selling,
   Build, Done: GVC_DEVMS.phases), what is next and when, units left, completion, and the Errors count
   the person sees. A headline sentence above says what's overdue, how many units are left and what's
   next. Grouped by STATE (New Jersey, Florida, New York, then "No state yet": order from GVC_MARKETS.devOrder, a person's own
   state first), and inside a state in a development's life order: under way (overdue, then next date), "In the pipeline" (lines
   from Jonathan's ND Pipeline the workspace has no development for: lighter rows, no job page), then folded Paused and Finished.
   A development with no milestones says "No phase set yet", never six empty bars. Every line fed by the pipeline carries the
   pipeline's own section word and the month it was last touched, in grey (assets/js/dev-pipeline.js does the grouping and the words);
   one sentence at the top says what the grey words are. A development with no town or homes of its own takes its line's.
   One the person may list but not open (an agent and a paused or finished one) is a name without a link.
   Start a development (R12): the button beside the filters and "Start this development" on a pipeline line lead to workspace/start-development/. Drawn
   only for someone who-sees.js says may (can('startDev') and the page start-dev) and only for the markets its switch names; nobody until then.
   Edit on a pipeline line and "Add to the pipeline" are pipeline-edit.js's, for whoever may start a development there, while its own switch is on.
   An NJ or FL agent (GVC_SEES devStates) gets their own state's lines only: no archived toggle, lead sentence or owner controls.
   Reads: dev_projects (the columns below), dev_pipeline (the daily read of ND Pipeline: the live lines only, gone_at null, in gid
   order, at most 300; no rows yet draws the developments alone, a failure only says so, and the stalled-read line goes by the
   live lines' newest read), then the listings of the developments in GVC_WS.HOMES and every house listing (HOME_COLS), so each home shows once (D169):
   folded into its development while its task is in TJ New Dev, and once every home is a listing the development leaves the rows
   and is named after its state's rows ("Now a listing: ..."). That read failing draws the developments as they are.
   A photo at the start of each row: the first open home's that has one (photo.js), read by itself; that read failing leaves the name or number tile.
   On a phone (720px and under) the board is a list of its own (phoneHtml): Under way or Pipeline, one at a time, then Paused, Finished and Archived folded;
   the headline, the search and the filters step aside (the top bar has the search and the +).
   A link to #line-<a pipeline line's id> opens the board at that line. For the owner, admins and
   marketing only (who-sees.js leadWarnings), also the lead counts' state and places (leads.js), for one more sentence after the
   headline: which active developments have a place leads come from gone quiet, or that the counts aren't available. A read
   that fails adds nothing.
   Needs: markets.js, property-library.js, who-sees.js, dev-build.js, dev-milestones.js, workspace-data.js (GVC_WS.devJob), dev-pipeline.js, skeleton.js, leads.js, photo.js.
   ============================================================ */
(function (global) {
  'use strict';
  var COLS = 'id,slug,label,market,status,facts,overview,milestones,match,next_milestone,house_listing_id,drive_folder,folder_state,asana_project_gid,archived_at,version';
  var PIPE_COLS = 'asana_gid,name,section,town,state,units,window_start,window_end,est_listing,listing_date,done,touched_at,read_at,dev_project_id,lot,gone_at';
  var HOME_COLS = 'id,slug,label,kind,market,stage,side,match,asana_gid,dev_project_id,unit:core->>unit,asana_section:asana->>section,gone:asana->>gone,est:milestones->estListingOn';
  var FOLDED = [['paused', 'Paused'], ['finished', 'Finished'], ['archived', 'Archived']];
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var NOT_YET = 'Not listed yet';
  var day = function (s) { return s ? String(s).slice(0, 10) : null; };
  function fmt(s) { if (!s) return ''; var d = new Date(day(s) + 'T12:00:00'); return isNaN(d) ? '' : global.GVC_WORDS.date(d, { year: String(d.getFullYear()) !== global.GVC_MARKETS.nyDay().slice(0, 4) }); }   // another year is said: a step due last March isn't this March's

  /* the units in words: "4 of 8 left" for a building, the house's state for a one-house development, "49 homes, 2 for rent" for a rental building, and "2 for sale, 1 sold" for a building whose number of units nobody has typed */
  function unitsWord(row, u) {
    var M = global.GVC_DEVMS;
    if (u && u.open && !(+u.total > 0)) return [[u.open.sale, 'for sale'], [u.open.rent, 'for rent'], [u.contract, 'in contract'], [u.sold, 'sold']].filter(function (x) { return +x[0] > 0; }).map(function (x) { return x.join(' '); }).join(', ') || null;
    if (!u || !(+u.total > 0)) return null;
    if (M.kindOf(row) === 'sfh' && +u.total === 1) return +u.sold ? 'Sold' : +u.contract ? 'In contract' : +u.listed ? 'For sale' : NOT_YET;
    return M.rentWord(u) || u.left + ' of ' + u.total + ' left';
  }

  /* the workspace's job for a development (GVC_WS.buildJobs, its homes and their Errors lines folded in), with what the board
     adds: the phases, the overdue count, the next thing still ahead (the headline's), units in words */
  function devJob(row, j, today) {
    var M = global.GVC_DEVMS, ov = row.overview || {};
    // an optional step ("… (if applicable)") is never overdue and never what's next (as GVC_WS.devJob)
    var open = (ov.open || []).filter(function (x) { return x && x.on && x.label && !/\bif applicable\b/i.test(x.label); });
    var ahead = open.filter(function (x) { return day(x.on) >= today; })[0];
    // paused, finished, archived, or its Asana project deleted: nothing is late there, as the headline and the emails have it (GVC_DEVMS.canBeLate)
    return Object.assign(j, {
      status: row.archived_at ? 'archived' : j.status, closed: false, phases: M.phases(row),
      town: (row.facts || {}).town || '', unitsWord: unitsWord(row, j.units),
      overdue: !M.canBeLate(row) ? 0 : open.length ? open.filter(function (x) { return day(x.on) < today; }).length : j.next && j.next.overdue ? 1 : 0,
      upcoming: ahead ? { label: String(ahead.label).trim(), on: day(ahead.on) } : j.next && j.next.on && !j.next.overdue ? j.next : null
    });
  }

  /* the six-segment lifeline; the current segment carries the next step */
  function lifeline(j) {
    var step = !j.next ? '' : '<span class="nd-step' + (j.next.overdue ? ' over' : '') + '">' + esc(j.next.label) + (j.next.on ? '<span class="sr"> · </span><small>' + esc(fmt(j.next.on)) + (j.next.overdue ? ', overdue' : '') + '</small>' : '') + '</span>' + (j.overdue > 1 ? '<span class="nd-build">' + j.overdue + ' steps late</span>' : '');
    var count = j.work ? '<span class="nd-build">' + esc(j.work.done + ' of ' + j.work.total + ' steps done') + '</span>' : '';
    if (j.stageIdx < 0) return '<div class="nd-line nd-none">' + (step + count || 'No phase set yet') + '</div>';
    var held = false, segs = j.phases.map(function (p, i) {
      var cur = i === j.stageIdx && p.state !== 'done', note = '';
      if (cur) { note = step; held = true; }
      if (p.key === 'build') note += count;
      var word = p.state === 'done' ? 'done' : p.state === 'progress' ? 'in progress' : 'not started';
      return '<li class="nd-seg ' + p.state + (cur ? ' cur' : '') + '"><i aria-hidden="true"></i><b>' + esc(p.name) + '</b><span class="sr">: ' + word + '</span>' + note + '</li>';
    }).join('');
    return '<ol class="nd-line" aria-label="Phases">' + segs + '</ol>' + (held || !step ? '' : '<div class="nd-after">' + step + '</div>');   // every phase it got to is done and a step is still open
  }

  function mount(host) {
    var P = global.GVC_PROPS, W = global.GVC_WS, SK = global.GVC_SKEL;
    var PL = global.GVC_PIPELINE, MK = global.GVC_MARKETS;
    var today = W.today(), f = Object.assign({ market: '', q: '', archived: false }, global.GVC_SEEK.kept()), S = null, rows = [], houses = [], jobs = [], listed = [], leads = null, pipe = [], pipeFailed = false, homesFailed = false, startIn = [], covers = {}, E = null, me = null, own = {};   // own: the pipeline lines that are a listing's own task
    var PHONE = global.matchMedia('(max-width:720px)');
    host.classList.add('nd');
    host.innerHTML = '<div class="ph-only" id="ndPhone" hidden><div class="ov-chips" id="ndTabs" role="group" aria-label="Show"></div>' +
      '<label class="ov-pick" id="ndPickL" hidden><span id="ndNow"></span><i class="ph ph-caret-up-down" aria-hidden="true"></i><select id="ndPick" aria-label="Market"></select></label></div>' +
      '<p class="nd-head" id="ndHead">' + (SK ? '<span class="skel-bar skel-head" aria-hidden="true"></span>' : '') + '</p>' +
      '<div class="nd-bar"><label class="search nd-q"><input id="ndQ" type="search" placeholder="Search developments" aria-label="Search developments"></label>' +
      '<div class="seg mkt" role="group" aria-label="Market" id="ndMkt" hidden></div>' +
      '<label class="nd-arch" id="ndArchL" hidden><input type="checkbox" id="ndArch"> Show archived</label><a class="b nd-start" id="ndStart" href="../start-development/" hidden>Start a development</a><button class="b nd-add" type="button" id="ndAdd" data-pe-add hidden>Add to the pipeline</button></div><div id="ndAddHost"></div>' +
      '<section class="card nd-link" id="ndLink" hidden><h3>Links to add <span class="n" id="ndLinkN"></span></h3><ul id="ndLinkL"></ul></section>' +
      '<div id="ndList"></div><p class="nd-foot" id="ndFoot"></p>';
    var $ = function (id) { return host.querySelector('#' + id); };
    $('ndQ').value = f.q; $('ndArch').checked = f.archived;
    if (SK) SK.show($('ndList'), 'dev', 6);

    function rest(path) { return P.call('/rest/v1' + path); }
    function errN(j) { return (j.match || []).filter(function (m) { return S.errorInScope(m, j); }).length; }
    function fixN(j) { return (j.match || []).filter(function (m) { return S.errorToFix(m, j); }).length; }   // only what this person can put right: the red count beside Errors
    /* a two-home lot's houses: { all: their numbers, links: those this person may open }; an agent may not list a closed one */
    function lotOf(row) {
      return { all: W.lotHomes(row, houses).map(function (h) { return h.n; }), links: W.lotHomes(row, houses, { open: S.view === 'agent' }) };
    }
    /* "House 1 · House 2" under the units, each a link to its listing; a lot only the pipeline names is plain text */
    function lotHtml(j, lines) {
      var link = {}, ns = PL.lotsOf(lines);
      j.lot.links.forEach(function (h) { link[h.n] = h.href; });
      j.lot.all.forEach(function (n) { if (ns.indexOf(String(n)) === -1) ns.push(String(n)); });
      ns = ns.sort().filter(function (n) { return link[n] || j.lot.all.indexOf(+n) === -1; });
      if (ns.length > 1 || (ns.length && link[ns[0]])) return '<div class="nd-lot">' + ns.map(function (n) { return link[n] ? '<a href="../job/' + esc(link[n]) + '">House ' + esc(n) + '</a>' : '<span>House ' + esc(n) + '</span>'; }).join('<i aria-hidden="true">·</i>') + '</div>';
      return !j.unitsWord && !j.lineHomes && PL.homesWord(lines) ? '<small>' + esc(PL.homesWord(lines)) + '</small>' : '';   // the units line already says how many
    }
    function build() {
      // an NJ or FL agent sees their own state's developments whatever their status (S.inList would cut a paused or finished one); everyone else as before
      var seen = S.devStates ? function (j) { return !j.archived && S.devStates.indexOf(j.market) !== -1; } : S.inList;
      var all = W.buildJobs({ properties: houses, pitches: [], devProjects: rows }, today, { archived: true }), rowOf = {}, est = {};
      rows.forEach(function (r) { rowOf[r.id] = r; });
      houses.forEach(function (h) { var on = h.est && h.est.on ? day(h.est.on) : day(h.est); if (on && on >= today) est[h.id] = on; });
      jobs = all.filter(function (j) { return j.type === 'development'; }).map(function (j) {
        var d = devJob(rowOf[j.id], j, today), ls = pipe.filter(function (r) { return r.dev_project_id === j.id && !r.gone_at; });
        // its own town and number of homes first, else its pipeline line's (a lot has a line a house)
        d.town = d.town || ls.map(function (r) { return r.town; }).filter(Boolean)[0] || '';
        d.cover = (covers[j.id] || [])[0] || null; d.covers = (covers[j.id] || []).slice(1);
        d.lineHomes = d.unitsWord ? 0 : ls.reduce(function (n, r) { return n + (+r.units > 0 ? +r.units : 0); }, 0);
        // a folded home's Est. Listing Date still ahead: the target when the pipeline has none ahead
        return Object.assign(d, { lot: lotOf(rowOf[j.id]), homeEst: (j.homes || []).map(function (h) { return est[h.id]; }).filter(Boolean).sort()[0] || null });
      }).filter(seen);
      // a development whose every home is a listing this person may list leaves the rows
      var mine = all.filter(S.inList), kept = W.onceEach(mine, jobs), byId = {};
      var over = function (l) { return l.stage === 'Sold' || l.stage === 'Rented'; };
      mine.forEach(function (j) { byId[j.id] = j; });
      listed = jobs.filter(function (j) { return kept.indexOf(j) === -1 && j.homeRows.some(function (ids) { return ids.some(function (id) { return byId[id]; }); }); }).map(function (j) {
        // each home's own listing: the one for sale, else the last this person may list
        var homes = j.homeRows.map(function (ids) { var ls = ids.map(function (id) { return byId[id]; }).filter(Boolean); return ls.filter(function (l) { return !l.closed; })[0] || ls.pop(); }).filter(Boolean);
        // one home, or one still to sell: the name and the link are that home's
        var unsold = homes.filter(function (l) { return !over(l); }), one = homes.length === 1 ? homes[0] : unsold.length === 1 ? unsold[0] : null;
        return { id: j.id, market: j.market, town: j.town, name: one ? one.name : j.name, dev: j.name, href: one ? one.href : j.href, errors: fixN(j),
          sold: !unsold.length };
      }).sort(function (a, b) { return a.name.localeCompare(b.name); });
      jobs = kept;
    }
    function paintMarkets() {
      var mk = S.markets, all = ['NYC', 'NJ', 'FL'], btns = null;
      if (mk === null) btns = [['', 'All']].concat(all.map(function (m) { return [m, m]; }));
      else if (mk.length > 1) btns = [['', mk.length === 2 ? 'Both' : 'All']].concat(all.filter(function (m) { return mk.indexOf(m) !== -1; }).map(function (m) { return [m, m]; }));
      if (!btns || !btns.some(function (b) { return b[0] === f.market; })) f.market = '';
      if (!S.archived) f.archived = false;
      $('ndMkt').innerHTML = btns ? btns.map(function (b) { return '<button type="button" aria-pressed="' + (b[0] === f.market) + '" data-v="' + b[0] + '">' + b[1] + '</button>'; }).join('') : '';
      $('ndMkt').hidden = !btns;
      $('ndArchL').hidden = !S.archived;
      $('ndPickL').hidden = !btns;   // the same choice on a phone, as its own list
      $('ndPick').innerHTML = (btns || []).map(function (b) { return '<option value="' + b[0] + '"' + (b[0] === f.market ? ' selected' : '') + '>' + (b[0] ? esc(MK.name(b[0])) : b[1] + ' markets') + '</option>'; }).join('');
      var o = $('ndPick').selectedOptions[0]; $('ndNow').textContent = o ? o.textContent : '';
    }
    function pass(j) {
      return (!f.market || j.market === f.market) && (PHONE.matches || !f.q || global.GVC_SEEK.match(f.q, [j.name, j.dev || '', j.town, j.market || ''].concat((j.homes || []).map(function (h) { return h.name || ''; })).join(' ')));
    }
    var byNext = function (a, b) {
      if (!!b.overdue !== !!a.overdue) return b.overdue ? 1 : -1;
      var x = a.next && a.next.on || '9999', y = b.next && b.next.on || '9999';
      return x < y ? -1 : x > y ? 1 : a.name.localeCompare(b.name);
    };
    // a completion date that has gone by (the Facts card's reading of "Q1 2026", "2027" and the like)
    function passed(c) { var F = global.GVC_JP && global.GVC_JP.devFacts, e = F && F.completionEnd(c); return !!e && e < W.today(); }
    var stall = null;
    // only a line gone quiet says so, in full: a month by itself read as the building's own date
    var freshHtml = function (r) {
      if (stall) return '';   // the read itself has stopped: no line says how fresh it is
      var fr = PL.freshness(r, new Date());
      return fr.stale ? '<span class="nd-fresh stale">' + esc(fr.text) + '</span>' : '';
    };
    /* the pipeline's own section word, as plain muted text ("Imminent"; the page says once whose word it is); nothing when it only repeats
       the group the line sits in (Active under way), and nothing under Paused, whatever the list says: paused is the workspace's own word (Matt, 2027-01-01) */
    var SAME = { under: ['active'], finished: ['finished'], archived: ['archived'] };
    function fromHtml(section, group) {
      var w = String(section || '').trim();
      if (!w || group === 'paused' || (SAME[group] || []).indexOf(w.toLowerCase()) !== -1) return '';
      return '<span class="nd-from" title="' + esc('Pipeline list: ' + w) + '">' + esc(w) + '</span>';
    }
    /* what the pipeline says of a development comes from its lines still open there: a house that closed adds no word, but keeps its number and its Edit */
    var allLines = false;   // Archived is on
    function saying(lines) { return allLines ? lines || [] : (lines || []).filter(function (r) { return PL.sectionKind(r.section) !== 'archived'; }); }
    /* a development the pipeline also lists: its section word, its target when the workspace has no next step, how fresh the line is */
    function feedHtml(j, lines, group) {
      lines = saying(lines);
      var ahead = !j.next && j.homeEst ? PL.windowWords({ est_listing: j.homeEst }, today) : '';
      if (!lines.length) return ahead ? '<p class="nd-feed"><span class="nd-win">' + esc(ahead) + '</span></p>' : '';
      var lead = lines.slice().sort(function (a, b) { return String(b.touched_at || '') < String(a.touched_at || '') ? -1 : 1; })[0];
      var win = j.next ? '' : lines.map(function (r) { return PL.windowWords(r, today); }).filter(Boolean)[0] || '';
      if (ahead && (!win || win === 'Target passed')) win = ahead;
      var from = fromHtml(lead.section, group);
      var parts = [from, win ? '<span class="nd-win">' + esc(win) + '</span>' : '', freshHtml(lead)].filter(Boolean);
      return parts.length ? '<p class="nd-feed">' + parts.join('<span class="sr"> · </span>') + '</p>' : '';
    }
    /* a line's own Edit, and under it its form or how its change went (pipeline-edit.js) */
    var editBtns = function (lines) { return E ? E.buttons(lines) : ''; };
    var editUnder = function (lines) { var x = E ? E.under(lines) : ''; return x ? '<div class="pe-under" data-pe-of="' + esc((lines || []).map(function (r) { return r.asana_gid; }).join(' ')) + '">' + x + '</div>' : ''; };
    /* a pipeline-only line: no lifeline, no job page (it has none), a lighter row */
    function lineHtml(r, group) {
      var town = [r.town, r.units > 0 ? r.units + (+r.units === 1 ? ' home' : ' homes') : ''].filter(Boolean).join(' · ');
      var win = PL.windowWords(r, today) || 'No target given', nc = !PL.confirmed(r, new Date());
      return '<li class="nd-pl" id="line-' + esc(r.asana_gid) + '" tabindex="-1" data-line="' + esc(r.asana_gid) + '"><div class="nd-pl-name"><span>' + esc(r.name) + '</span>' + (town ? '<small>' + esc(town) + '</small>' : '') +
        (group !== 'archived' && group !== 'finished' && startIn.indexOf(r.state) !== -1 ? '<a class="nd-go" href="../start-development/?line=' + esc(encodeURIComponent(r.asana_gid)) + '">Start this development<span class="sr">: ' + esc(r.name) + '</span></a>' : '') + editBtns([r]) + '</div>' +
        '<div class="nd-pl-when">' + fromHtml(r.section, group) + '<span class="nd-win' + (win === 'Target passed' || win === 'No target given' ? ' passed' : '') + '">' + esc(win) + '</span></div>' +
        '<div class="nd-pl-age">' + freshHtml(r) + (nc ? '<span class="nd-nc">Not confirmed</span>' : '') + '</div>' + editUnder([r]) + '</li>';
    }
    /* after a state's developments under way: those whose homes are listings now, one line for those still for sale, one for those all sold */
    function listedHtml(list) {
      return [['Now a listing', false], ['Sold', true]].map(function (k) {
        var l = list.filter(function (x) { return x.sold === k[1]; });
        return l.length ? '<p class="nd-listed">' + k[0] + ': ' + l.map(function (x) { return '<a href="../' + esc(x.href) + '">' + esc(x.name) + '</a>'; }).join(', ') + '</p>' : '';
      }).join('');
    }
    function itemHtml(it, group) { return it.job ? rowHtml(it.job, it.lines, group) : lineHtml(it.line, group); }
    function rowHtml(j, lines, group) {
      var e = S.errors !== 'none' ? errN(j) : 0;
      var town = [j.town, j.market].filter(Boolean).join(', ');
      return '<li class="nd-row" data-slug="' + esc(j.slug) + '">' + global.GVC_PHOTO.html({ name: j.name, cover: j.cover, others: j.covers }, { w: 240 }) +
        '<div class="nd-name">' + (S.inScope(j) ? '<a href="../' + esc(j.href) + '">' + esc(j.name) + '</a>' : '<b>' + esc(j.name) + '</b>') + (town ? '<small>' + esc(town) + '</small>' : '') + feedHtml(j, lines, group) + editBtns(lines) +
        (S.syncs && global.GVC_SYNCB ? '<div class="nd-sync">' + global.GVC_SYNCB(W.syncOf(j)) + '</div>' : '') + '</div>' +
        '<div class="nd-life">' + lifeline(j) + '</div>' +
        '<div class="nd-units">' + (j.unitsWord ? esc(j.unitsWord) : j.lineHomes ? j.lineHomes + (j.lineHomes === 1 ? ' home' : ' homes') : '<span class="soft">Units not set</span>') + lotHtml(j, lines) + '</div>' +
        '<div class="nd-done">' + (j.completion ? '<small>Completion</small>' + esc(j.completion) + (passed(j.completionOn) ? ' <span class="nd-past">date has passed</span>' : '') + (j.completionFrom ? '<small class="nd-src">From ' + esc(j.completionFrom) + '</small>' : '') : '') + '</div>' +
        '<div class="nd-err">' + (e ? '<a href="../match/">' + e + ' to fix</a>' : '') + '</div>' + editUnder(lines) + '</li>';
    }
    /* ---------- a phone's list ---------- */
    function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
    function phoneRow(j, lines, group) {
      var said = saying(lines), e = S.errors !== 'none' ? errN(j) : 0, n = j.next, lead = said.slice().sort(function (a, b) { return String(b.touched_at || '') < String(a.touched_at || '') ? -1 : 1; })[0];
      var wins = n ? [] : [j.homeEst ? PL.windowWords({ est_listing: j.homeEst }, today) : ''].concat(said.map(function (r) { return PL.windowWords(r, today); })).filter(Boolean), win = wins.filter(function (x) { return x !== 'Target passed'; })[0] || wins[0] || '';
      var when = n ? n.label + (n.on ? (n.overdue ? ', overdue since ' : ', ') + fmt(n.on) : '') : win ? cap(win) : j.stageIdx < 0 && !j.work && group === 'under' ? 'No phase set yet' : '';
      var units = j.unitsWord || (j.lineHomes ? j.lineHomes + (j.lineHomes === 1 ? ' home' : ' homes') : 'Units not set');
      var lot = lotHtml(j, lines), under = lot.indexOf('<div') === 0, from = lead ? String(lead.section || '').trim() : ''; if ((SAME[group] || []).indexOf(from.toLowerCase()) !== -1) from = '';
      var bad = S.syncs ? (W.syncOf(j) || []).filter(function (b) { return b.ok === false; }) : [];
      var fr = lead && !stall ? PL.freshness(lead, new Date()) : null, tag = S.inScope(j) ? 'a' : 'div';
      return '<li data-slug="' + esc(j.slug) + '"><' + tag + ' class="rs"' + (tag === 'a' ? ' href="../' + esc(j.href) + '"' : '') + '>' + global.GVC_PHOTO.html({ name: j.name, cover: j.cover, others: j.covers }, { w: 240 }) +
        '<span class="rs-b"><span class="rs-n"><b data-raw>' + esc(j.name) + '</b></span><small>' + esc([j.town || (j.market ? MK.name(j.market) : ''), j.stageIdx < 0 ? '' : String(j.stage).toLowerCase()].filter(Boolean).join(', ')) + '</small>' +
        (when ? '<span class="pj-d' + (n && n.overdue ? ' late' : '') + '">' + esc(when) + '</span>' : '') +
        '<small>' + esc(units) + (e ? ', <span class="nd-fix">' + e + ' to fix</span>' : '') + '</small>' + (under ? '' : lot) +
        (j.completion ? '<small>Completion ' + esc(j.completion) + (passed(j.completionOn) ? ', date has passed' : '') + (j.completionFrom ? ', from ' + esc(j.completionFrom) : '') + '</small>' : '') +
        (bad.length ? '<small class="nm-w">' + esc(bad.map(function (b) { return b.src + ': ' + b.why; }).join('. ')) + '</small>' : '') +
        (from ? '<small>' + esc(from) + '</small>' : '') + (fr && fr.stale ? '<small class="nd-old">' + esc(fr.text) + '</small>' : '') + '</span></' + tag + '>' + (under ? lot : '') + (editBtns(lines) ? '<div class="pe-row">' + editBtns(lines) + '</div>' : '') + editUnder(lines) + '</li>';
    }
    function phoneLine(r, group) {
      var small = [r.town || (r.state ? MK.name(r.state) : ''), r.units > 0 ? r.units + (+r.units === 1 ? ' home' : ' homes') : ''].filter(Boolean).join(', '), win = PL.windowWords(r, today);
      var fr = stall ? null : PL.freshness(r, new Date()), notes = [String(r.section || '').trim(), PL.confirmed(r, new Date()) ? '' : 'Not confirmed', fr && fr.stale ? fr.text : ''].filter(Boolean).join('. ');
      return '<li class="nd-ln" id="line-' + esc(r.asana_gid) + '" tabindex="-1" data-line="' + esc(r.asana_gid) + '"><span><b data-raw>' + esc(r.name) + '</b>' + (small ? '<small>' + esc(small) + '</small>' : '') + (notes ? '<small>' + esc(notes) + '</small>' : '') +
        (group !== 'archived' && group !== 'finished' && startIn.indexOf(r.state) !== -1 ? '<a class="nd-go" href="../start-development/?line=' + esc(encodeURIComponent(r.asana_gid)) + '">Start this development<span class="sr">: ' + esc(r.name) + '</span></a>' : '') + editBtns([r]) +
        '</span><em>' + esc(win ? cap(win) : 'No date') + '</em>' + editUnder([r]) + '</li>';
    }
    function phoneHtml(G) {
      var all = function (k) { return G.reduce(function (l, g) { return l.concat(g[k]); }, []); };
      var under = all('under').sort(function (a, b) { return byNext(a.job, b.job); }), lines = all('pipeline'), on = f.tab === 'pipe' ? 'pipe' : 'under';
      var item = function (it, group) { return it.job ? phoneRow(it.job, it.lines || [], group) : phoneLine(it.line, group); };
      $('ndTabs').innerHTML = [['under', 'Under way', under.length], ['pipe', 'Pipeline', lines.length]].map(function (t) { return '<button type="button" data-v="' + t[0] + '" aria-pressed="' + (t[0] === on) + '">' + t[1] + ' ' + t[2] + '</button>'; }).join('');
      var none = function (w) { return '<div class="empty"><b>Nothing ' + w + '</b>' + (f.market ? '<button class="b" type="button" data-clear>Show every market</button>' : '') + '</div>'; };
      var body = on === 'under' ? (under.length ? '<ul class="rss" data-turn>' + under.map(function (it) { return item(it, 'under'); }).join('') + '</ul>' : none('is under way')) + listedHtml(all('listed'))
        : lines.length ? '<ul class="card nd-lns" data-collapse="off">' + lines.map(function (r) { return phoneLine(r, 'pipeline'); }).join('') + '</ul>' : none('is in the pipeline');
      if (on === 'pipe' && E && E.canAdd()) body += '<button class="b nd-addp" type="button" data-pe-add' + (E.busyAdd() ? ' disabled' : '') + (E.away() ? ' aria-describedby="peAway"' : '') + '>Add to the pipeline</button>';
      return body + FOLDED.map(function (k) {
        var list = all(k[0]);
        return list.length ? '<details class="card nd-fold" data-group="' + k[0] + '" data-collapse="off"><summary>' + k[1] + ' <span class="n">' + list.length + '</span></summary><ul>' + list.map(function (it) { return item(it, k[0]); }).join('') + '</ul></details>' : '';
      }).join('');
    }
    /* the one lead sentence after the headline (stage 11d): the counts aren't available, or which active developments on this list
       have a place gone quiet (Task 3's rule); nothing when all is well or nothing could be read */
    function leadSentence(list) {
      var LD = global.GVC_LEADS;
      if (!leads || !LD) return '';
      if (LD.showsUnavailable(leads.mode)) return LD.UNAVAILABLE;
      var act = {};
      list.forEach(function (j) { if (W.isLiveDev(j)) act[j.id] = j.name; });
      var names = [], seen = {};
      LD.quietPlaces(leads.places, leads.st.readDay).forEach(function (p) { if (p.devId && act[p.devId] && !seen[p.devId]) { seen[p.devId] = 1; names.push(act[p.devId]); } });
      if (!names.length) return '';
      names.sort(function (a, b) { return a.localeCompare(b); });
      if (names.length === 1) return 'Leads have gone quiet at ' + names[0] + '.';
      return 'Leads have gone quiet at ' + names.length + ' developments: ' + names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] + '.';
    }
    /* the counts' state and places, once, for the people who may act on them; null when not asked, off or unreadable */
    function readLeads() {
      var LD = global.GVC_LEADS;
      if (!LD || !S.can('leadWarnings')) return Promise.resolve(null);
      var call = function (path, init) { return P.call(path, init); }, today = LD.nyDay(new Date());
      return LD.readState(call).then(function (st) {
        var m = LD.mode(st, today);
        if (m === 'off') return null;
        if (LD.showsUnavailable(m)) return { st: st, mode: m, places: null };
        return LD.readPlaces(call).then(function (pl) { return pl ? { st: st, mode: m, places: pl } : null; });
      }).then(null, function () { return null; });
    }
    /* the markets this person may start a development in, now: [] unless who-sees.js says they may and the switch is on for one of theirs */
    function readStart() {
      var F = global.GVC_DEV_START, A = global.GVC_DEV_ASK;
      if (!F || !A || !S.can('startDev') || !S.pageAllowed('start-dev')) return Promise.resolve([]);
      return A.readSwitch().then(function (sw) { var on = sw.markets.concat(sw.quiet || []); return F.offered(S.markets).filter(function (m) { return on.indexOf(m) !== -1; }); });   // while the desktop app is quiet the way to the form stays: its page says why nothing can be started
    }
    /* a phone's + in the top bar, for whoever has the button */
    function topAdd() {
      var s = document.getElementById('wsSearchBtn');
      if (!startIn.length || !s || document.getElementById('addTop')) return;
      var t = document.createElement('a'); t.id = 'addTop'; t.className = 'ph-add ph-only'; t.href = '../start-development/'; t.setAttribute('aria-label', 'Start a development');
      t.innerHTML = '<i class="ph ph-plus" aria-hidden="true"></i>'; s.parentNode.insertBefore(t, s);
    }
    function headline(list) {
      var lead = leadSentence(list), h = headlineOf(list);
      return lead ? h + ' ' + esc(lead) : h;
    }
    /* "17 units left across 5 developments, 4 houses not listed yet": the same words as the rows, so a house that says "Not listed yet" is
       counted as that and never as a unit left. '' when no development has its units */
    function unitsLine(act) {
      var withU = act.filter(function (j) { return j.unitsWord && +j.units.total > 0 && !j.units.rental; }), soon = withU.filter(function (j) { return j.unitsWord === NOT_YET; }).length;
      var n = withU.length - soon, left = withU.reduce(function (t, j) { return t + (j.unitsWord === NOT_YET ? 0 : +j.units.left || 0); }, 0), parts = [];
      if (n) parts.push(left + ' unit' + (left === 1 ? '' : 's') + ' left across ' + n + ' development' + (n === 1 ? '' : 's'));
      if (soon) parts.push(soon + ' house' + (soon === 1 ? '' : 's') + ' not listed yet');
      act.forEach(function (j) { if (j.unitsWord && +j.units.total > 0 && j.units.rental) parts.push(esc((+j.units.rental.rent > 0 ? j.units.rental.rent + ' for rent' : j.unitsWord) + ' at ' + j.name)); });   // a rental building has no units left, only homes for rent
      act.forEach(function (j) { if (j.unitsWord && !(+j.units.total > 0)) parts.push(esc(j.unitsWord + ' at ' + j.name)); });   // how many it has in all isn't known, so it is never in "units left"
      return parts.join(', ');
    }
    function headlineOf(list) {
      var act = list.filter(function (j) { return j.status === 'active'; });
      if (!act.length) return 'No active developments.';
      // an NJ or FL agent hears only how many homes are left, in those words: no overdue clause, no next step
      if (S.devStates) return (unitsLine(act) || 'Units not set yet') + '.';
      // how many developments have work past its date (not how many Asana tasks: an old project's open tasks would swamp it)
      var over = W.lateDevs(act).length, units = unitsLine(act);   // the Overview's count is this one too
      var nx = act.filter(function (j) { return j.upcoming; }).sort(function (a, b) { return a.upcoming.on < b.upcoming.on ? -1 : a.upcoming.on > b.upcoming.on ? 1 : 0; })[0];
      var parts = [];
      parts.push(over ? '<b class="over">Overdue work at ' + over + ' development' + (over === 1 ? '' : 's') + '</b>' : 'Nothing overdue');
      if (units) parts.push(units);
      if (nx) parts.push('Next: ' + esc(nx.upcoming.label) + ' at ' + esc(nx.name) + ', ' + esc(fmt(nx.upcoming.on)));
      return parts.join('. ') + '.';
    }
    function render() {
      global.GVC_SEEK.keep(f);
      var phone = PHONE.matches, arch = f.archived || (phone && S.archived);   // on a phone Archived is a fold of its own, for whoever may show it
      var shown = jobs.filter(function (j) { return (arch || !j.archived) && pass(j); });
      var here = {}; shown.forEach(function (j) { here[j.id] = true; }); allLines = arch;
      var live = pipe.filter(function (r) {
        if (r.dev_project_id && here[r.dev_project_id]) return !S.devStates || S.devStates.indexOf(r.state) !== -1;   // its development is on the page, so the line is too, whatever its section and whatever was searched for
        return (arch || PL.sectionKind(r.section) !== 'archived') && (!S.devStates || S.devStates.indexOf(r.state) !== -1) &&
          (!f.market || r.state === f.market) && (phone || !f.q || global.GVC_SEEK.match(f.q, r.name + ' ' + (r.town || '')));
      });
      stall = PL.stalled(pipe, new Date());
      $('ndHead').innerHTML = headline(jobs.filter(function (j) { return !f.market || j.market === f.market; }));
      var G = PL.group(shown, live, { order: MK.devOrder(), first: S.markets || [], sort: byNext, listed: listed.filter(pass) });
      var oneState = !!S.devStates && S.devStates.length === 1;
      var note = [pipeFailed ? 'The pipeline list couldn\'t be read' : stall ? 'The pipeline list hasn\'t been read since ' + stall.since : '',
        homesFailed ? 'The listings couldn\'t be read, so some homes and their links may be missing' : ''].filter(Boolean).join('. ');
      var fed = !!live.length && 'Gray words such as Imminent are copied from the team\'s pipeline list, not from the building work.';
      $('ndPhone').hidden = false;
      if (phone) {
        var quiet = leadSentence(jobs.filter(function (j) { return !f.market || j.market === f.market; }));
        $('ndList').innerHTML = [note, quiet].filter(Boolean).map(function (t) { return '<p class="nd-stall" role="status">' + esc(t) + '</p>'; }).join('') + phoneHtml(G);
      } else $('ndList').innerHTML = (note ? '<p class="nd-stall" role="status">' + esc(note) + '</p>' : '') + (fed ? '<p class="nd-stall nd-fed">' + esc(fed) + '</p>' : '') + G.map(function (g) {
        var name = g.code ? MK.name(g.code) : 'No state yet', counts = PL.stateCounts(g);
        var head = oneState ? '' : '<div class="nd-sh"><h2>' + esc(name) + '</h2>' + (counts ? '<span class="nd-sc">' + esc(counts) + '</span>' : '') + '</div>';
        var under = g.under.length ? '<section class="card nd-group" data-group="active" data-collapse="off"><h3 class="sr">Under way</h3><ul class="nd-rows">' + g.under.map(function (it) { return itemHtml(it, 'under'); }).join('') + '</ul></section>' : '';
        var inPipe = g.pipeline.length ? '<section class="card nd-group nd-pipe" data-group="pipeline" data-collapse="off"><h3 class="nd-sub">In the pipeline <span class="n">' + g.pipeline.length + '</span></h3><ul class="nd-rows">' +
          g.pipeline.map(function (r) { return lineHtml(r, 'pipeline'); }).join('') + '</ul></section>' : '';
        var folded = FOLDED.map(function (k) {
          var list = g[k[0]];
          return list.length ? '<details class="card nd-group" data-group="' + k[0] + '"><summary>' + esc(k[1]) + ' <span class="n">' + list.length + '</span></summary><ul class="nd-rows">' + list.map(function (it) { return itemHtml(it, k[0]); }).join('') + '</ul></details>' : '';
        }).join('');
        return '<div class="nd-state" data-state="' + esc(g.code || '') + '">' + head + under + listedHtml(g.listed) + inPipe + folded + '</div>';
      }).join('') || '<div class="card empty">' + (jobs.length || listed.length || pipe.length ? '<b>Nothing here matches</b>Try part of the name or the town.<button class="b" type="button" data-clear>Show everything</button>' : 'No developments yet.') + '</div>';
      var n = shown.length;
      $('ndFoot').textContent = n + ' development' + (n === 1 ? '' : 's');
      var tl = S.devStates ? [] : W.taskFlags(jobs.filter(function (j) { return j.status === 'active' && !j.archived; }));
      $('ndLink').hidden = !tl.length; $('ndLinkN').textContent = tl.length;
      $('ndLinkL').innerHTML = tl.map(function (t) { return '<li><a href="../' + esc(t.href) + '">' + esc(t.job) + '</a><span>' + esc(t.text) + '</span></li>'; }).join('');
      $('ndAdd').hidden = !(E && E.canAdd()); $('ndAdd').disabled = !!E && E.busyAdd(); if (E && E.away()) $('ndAdd').setAttribute('aria-describedby', 'peAway'); else $('ndAdd').removeAttribute('aria-describedby'); $('ndAddHost').innerHTML = E ? E.add() : '';
      // the reason is for what is shut in sight: a phone's Under way tab may have none of it
      if ($('peAway')) $('peAway').hidden = !$('ndAdd').offsetParent && !$('ndList').querySelector('[data-pe],[data-pe-add]');
      if (SK) SK.done($('ndList'));
    }
    /* drawn again after a change here: the folds stay as they were, and so does the focus, with its place in a box being typed in */
    function redraw() {
      var on = document.activeElement, id = on && host.contains(on) ? on.id || (on.dataset.pe ? 'pe:' + on.dataset.pe : '') : '', at = null, other = on && !id && host.contains(on) ? on : null; try { at = on.selectionStart; } catch (e) { /* a date has none */ }
      var open = [].map.call($('ndList').querySelectorAll('details[open]'), function (d) { return [((d.closest('.nd-state') || {}).dataset || {}).state, d.dataset.group]; });
      var was = other && ((other.closest('.nd-state') || {}).dataset || {}).state;
      render();
      $('ndList').querySelectorAll('details').forEach(function (d) { var s = ((d.closest('.nd-state') || {}).dataset || {}).state; if (open.some(function (x) { return x[0] === s && x[1] === d.dataset.group; }) || d.querySelector('.pe-form')) d.open = true; });
      if (global.GVC_WORDS) global.GVC_WORDS.tidy(host);
      var inState = function (e) { return ((e.closest('.nd-state') || {}).dataset || {}).state; };   // two states can each have a "Paused 1"
      var x = other ? [].find.call(host.querySelectorAll(other.tagName), function (e) { return inState(e) === was && e.textContent === other.textContent && e.getAttribute('href') === other.getAttribute('href'); }) : !id ? null : id.indexOf('pe:') === 0 ? host.querySelector('[data-pe="' + id.slice(3) + '"]') : document.getElementById(id);
      if (x && x !== document.activeElement) { x.focus({ preventScroll: true }); try { if (typeof at === 'number') x.setSelectionRange(at, at); } catch (e) { /* the same */ } }
    }
    /* a link to one pipeline line (#line-<id>, from the search): its group opened, the line on screen and focused. On the board
       already, a search or market that hides the line is cleared first */
    function toLine(again) {
      var id = /^#(line-\d+)$/.exec(global.location.hash || ''), li = id && document.getElementById(id[1]);
      if (id && !li && PHONE.matches && f.tab !== 'pipe') { f.tab = 'pipe'; render(); li = document.getElementById(id[1]); }
      if (id && !li && again && (f.q || f.market)) { f.q = ''; f.market = ''; $('ndQ').value = ''; paintMarkets(); render(); li = document.getElementById(id[1]); }
      if (!li) return;
      var shut = li.closest('details'); if (shut) shut.open = true;
      li.scrollIntoView({ block: 'center', behavior: 'instant' }); li.focus({ preventScroll: true });
    }
    global.addEventListener('hashchange', function () { global.GVC_SEEK.keep(f); if (S) toLine(true); });
    $('ndMkt').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      this.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); });
      f.market = b.dataset.v; render();
    });
    $('ndQ').addEventListener('input', function () { f.q = this.value.trim().toLowerCase(); if (S) render(); });
    $('ndList').addEventListener('click', function (e) {
      if (!e.target.closest('[data-clear]')) return;
      f.q = ''; f.market = ''; $('ndQ').value = ''; paintMarkets(); render(); (PHONE.matches ? $('ndTabs').querySelector('[aria-pressed="true"]') : $('ndQ')).focus();
    });
    $('ndTabs').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; f.tab = b.dataset.v; render(); $('ndTabs').querySelector('[aria-pressed="true"]').focus(); });
    $('ndPick').addEventListener('change', function () { f.market = this.value; paintMarkets(); render(); });
    PHONE.addEventListener('change', function () { if (S) { paintMarkets(); render(); if (global.GVC_WORDS) global.GVC_WORDS.tidy(host); } });
    $('ndArch').addEventListener('change', function () { f.archived = this.checked; if (S) render(); });

    return Promise.all([
      P.whoAmI().then(function (w) { if (w && w.checkFailed) throw new Error(global.GVC_SHELL.CANT_CHECK); me = w; return global.GVC_SEES.of(w); }),   // a check that failed is never an empty board: it says it couldn't load
      rest('/dev_projects?select=' + COLS),
      // the pipeline is a bonus: a read that fails only says so, and the developments still draw
      rest('/dev_pipeline?select=' + PIPE_COLS + '&gone_at=is.null&order=asana_gid&limit=300').then(function (x) { return x || []; }, function () { pipeFailed = true; return []; })
    ]).then(function (r) {
      S = r[0]; rows = S.devRows(r[1]); pipe = r[2] || [];
      // the homes are a bonus too: a read that fails leaves every development as it is
      var ids = function (list) { return '(' + list.map(encodeURIComponent).join(',') + ')'; };
      var lots = rows.filter(function (x) { return W.homesOf(x); }).map(function (x) { return x.id; }), own = rows.map(function (x) { return x.house_listing_id; }).filter(Boolean);
      var asks = [lots.length ? 'dev_project_id.in.' + ids(lots) : '', own.length ? 'id.in.' + ids(own) : ''].filter(Boolean);
      return Promise.all([asks.length ? rest('/properties?select=' + HOME_COLS + '&or=(' + asks.join() + ')&stage=not.is.null').then(null, function () { homesFailed = true; return []; }) : [], readLeads(), readStart(),
        // the photos: the open homes' that have one, for sale before the rest; a read that fails leaves the tiles
        rows.length ? rest('/properties?select=dev_project_id,id,slug,stage,cover:de->>cover&de->>cover=not.is.null&stage=in.(' + encodeURIComponent('Prep,Live,"Accepted offer","In contract"') + ')&or=(dev_project_id.in.' + ids(rows.map(function (x) { return x.id; })) + (own.length ? ',id.in.' + ids(own) : '') + ')&order=slug').then(null, function () { return []; }) : [],
        S.can('startDev') && pipe.length ? rest('/properties?select=asana_gid&asana_gid=in.' + ids(pipe.map(function (x) { return x.asana_gid; }))).then(null, function () { return null; }) : []]);
    }).then(function (r) {
      houses = r[0] || []; leads = r[1]; if (!r[4]) own.failed = true; else r[4].forEach(function (p) { own[p.asana_gid] = true; });
      startIn = r[2]; $('ndStart').hidden = !startIn.length;
      rows.forEach(function (d) { covers[d.id] = W.coversOf((r[3] || []).filter(function (p) { return p.dev_project_id === d.id || p.id === d.house_listing_id; })); });
      if (global.GVC_PIPE_EDIT && global.GVC_DEV_EDIT && S.can('startDev')) {
        E = global.GVC_PIPE_EDIT.make({ see: S, me: me, call: function (path, init) { return P.call(path, init); }, esc: esc, today: today, rows: function () { return pipe; }, listing: function (gid) { return own[gid] || houses.some(function (p) { return String(p.asana_gid || '') === String(gid); }) || (own.failed ? 'maybe' : false); },
          devs: function () { return rows.filter(function (x) { return (x.status === 'active' || x.status === 'dormant') && !x.archived_at; }).map(function (x) { var k = x.facts || {}, A = global.GVC_DEV_ADDRESSES; return { names: [x.label].concat(A ? A.ofDev(x) : k.address || []), name: x.label, town: k.town, market: x.market }; }); },
          devOf: function (id) { return jobs.filter(function (j) { return j.id === id && S.inScope(j); })[0] || null; },
          changed: function (row, fresh) { if (fresh) pipe.push(row); build(); }, redraw: redraw });
        E.wire(host); E.load();
      }
      topAdd();
      build(); paintMarkets(); render();
      if (global.GVC_WORDS) global.GVC_WORDS.tidy(host);
      toLine();
      // the side panel's Errors count, as the Errors page counts: live developments only
      return { jobs: jobs, errors: jobs.filter(function (j) { return W.isLiveDev(j); }).reduce(function (n, j) { return n + fixN(j); }, listed.reduce(function (n, j) { return n + j.errors; }, 0)) };
    }, function (e) {
      if (SK) SK.done($('ndList'));
      // the shell's plain line (a dropped connection or a fault in the page's code is never shown as code); what the database said still is
      if (e && e.status && !e.reach && e.status !== 401 && e.status !== 403) {   // the database answered with a fault: its own words help nobody here
        if (global.console) global.console.warn('The database refused a read (a passing fault, or a migration that has not been applied):', e.message);
        $('ndList').innerHTML = '<div class="card empty"><b>The developments couldn\'t load</b>Nothing is lost. Try again in a moment; if it keeps happening, tell Matt.<div style="margin-top:14px"><button class="b primary" type="button" data-reload>Reload the page</button></div></div>';
        $('ndList').querySelector('[data-reload]').onclick = function () { global.location.reload(); };
      } else global.GVC_SHELL.couldntLoad({ host: $('ndList'), title: 'The developments couldn\'t load', e: e, needs: ['GVC_PROPS', 'GVC_WS', 'GVC_SEES', 'GVC_DEVMS', 'GVC_JP', 'GVC_PIPELINE'] });
      throw e;
    });
  }

  global.GVC_NEWDEV = { mount: mount, devJob: devJob, unitsWord: unitsWord, COLS: COLS };
})(window);
