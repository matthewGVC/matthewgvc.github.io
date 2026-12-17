/* ============================================================
   NEW DEV BOARD — every development at a glance (new-dev plan, A5; Matt 2026-12-14: "big picture
   goes for everyone that can see new devs").

     GVC_NEWDEV.mount(host)    → draws the board into host; a skeleton until the data arrives
     GVC_NEWDEV.devJob(row, house, today) → the job who-sees and the board read (pure; the tests use it)

   One row per development: name and town, a six-phase lifeline (Land & plans, Design, Launch, Selling,
   Build, Done: GVC_DEVMS.phases), what is next and when, units left, completion, and the Errors count
   the person sees. A headline sentence above says what's overdue, how many units are left and what's
   next. Grouped by STATE (New Jersey, Florida, New York, then "No state yet": order from GVC_MARKETS.devOrder, a person's own
   state first), and inside a state in a development's life order: under way (overdue, then next date), "In the pipeline" (lines
   from Jonathan's ND Pipeline the workspace has no development for: lighter rows, no job page), then folded Paused and Finished.
   A development with no milestones says "Not tracked yet", never six empty bars. Every line fed by the pipeline says the
   pipeline's own section word and how fresh it is (assets/js/dev-pipeline.js does the grouping and the words).
   An NJ or FL agent (GVC_SEES devStates) gets their own state's lines only: no archived toggle, lead sentence or owner controls.
   Reads: dev_projects (the columns below), dev_pipeline (the daily read of ND Pipeline: the live lines only, gone_at null, in gid
   order, at most 300; no rows yet draws the developments alone, a failure only says so, and the stalled-read line goes by the
   live lines' newest read), then properties id,match for one-house developments. For the owner, admins and
   marketing only (who-sees.js leadWarnings), also the lead counts' state and places (leads.js), for one more sentence after the
   headline: which active developments have a place leads come from gone quiet, or that the counts aren't available. A read
   that fails adds nothing.
   Needs: markets.js, property-library.js, who-sees.js, dev-build.js, dev-milestones.js, workspace-data.js (GVC_WS.devJob), dev-pipeline.js, skeleton.js, leads.js.
   ============================================================ */
(function (global) {
  'use strict';
  var COLS = 'id,slug,label,market,status,facts,overview,milestones,match,next_milestone,house_listing_id,drive_folder,folder_state,asana_project_gid,archived_at,version';
  var PIPE_COLS = 'asana_gid,name,section,town,state,units,window_start,window_end,est_listing,listing_date,done,touched_at,read_at,dev_project_id,lot,gone_at';
  var FOLDED = [['paused', 'Paused'], ['finished', 'Finished'], ['archived', 'Archived']];
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var day = function (s) { return s ? String(s).slice(0, 10) : null; };
  function fmt(s) { if (!s) return ''; var d = new Date(day(s) + 'T12:00:00'); return isNaN(d) ? '' : d.getDate() + ' ' + MON[d.getMonth()]; }

  /* the units in words: "4 of 8 left" for a building, the house's state for a one-house development */
  function unitsWord(row, u) {
    var M = global.GVC_DEVMS;
    if (!u || !(+u.total > 0)) return null;
    if (M.kindOf(row) === 'sfh' && +u.total === 1) return +u.sold ? 'Sold' : +u.contract ? 'In contract' : +u.listed ? 'For sale' : 'Not listed yet';
    return u.left + ' of ' + u.total + ' left';
  }

  /* the workspace's job for a development (GVC_WS.devJob), with what the board adds: the phases, the house's Errors
     lines folded in (stamped as the house's own, as buildJobs folds them), the overdue count, the next thing still
     ahead (the headline's), units in words */
  function devJob(row, house, today) {
    var M = global.GVC_DEVMS, W = global.GVC_WS;
    var j = W.devJob(row, today), ov = row.overview || {};
    if (house) j.match = j.match.concat(W.activeMatch(house.match).map(function (m) { return Object.assign({}, m, { owner: { id: house.id, table: 'properties' } }); }));
    // an optional step ("… (if applicable)") is never overdue and never what's next (as GVC_WS.devJob)
    var open = (ov.open || []).filter(function (x) { return x && x.on && x.label && !/\(if applicable\)/i.test(x.label); });
    var ahead = open.filter(function (x) { return day(x.on) >= today; })[0];
    return Object.assign(j, {
      status: row.archived_at ? 'archived' : j.status, closed: false, phases: M.phases(row),
      town: (row.facts || {}).town || '', unitsWord: unitsWord(row, j.units),
      overdue: open.length ? open.filter(function (x) { return day(x.on) < today; }).length : j.next && j.next.overdue ? 1 : 0,
      upcoming: ahead ? { label: String(ahead.label).trim(), on: day(ahead.on) } : j.next && j.next.on && !j.next.overdue ? j.next : null
    });
  }

  /* the six-segment lifeline; the current segment carries the next step */
  function lifeline(j) {
    if (j.stageIdx < 0) return '<div class="nd-line nd-none">Not tracked yet</div>';
    var segs = j.phases.map(function (p, i) {
      var cur = i === j.stageIdx && p.state !== 'done', note = '';
      if (cur && j.next) note = '<span class="nd-step' + (j.next.overdue ? ' over' : '') + '">' + esc(j.next.label) + (j.next.on ? '<span class="sr"> · </span><small>' + esc(fmt(j.next.on)) + (j.next.overdue ? ', overdue' : '') + '</small>' : '') + '</span>';
      if (p.key === 'build' && j.construction) note += '<span class="nd-build">' + esc(j.construction.done + ' of ' + j.construction.total) + '</span>';
      var word = p.state === 'done' ? 'done' : p.state === 'progress' ? 'in progress' : 'not started';
      return '<li class="nd-seg ' + p.state + (cur ? ' cur' : '') + '"><i aria-hidden="true"></i><b>' + esc(p.name) + '</b><span class="sr">: ' + word + '</span>' + note + '</li>';
    }).join('');
    return '<ol class="nd-line" aria-label="Phases">' + segs + '</ol>';
  }

  function mount(host) {
    var P = global.GVC_PROPS, W = global.GVC_WS, SK = global.GVC_SKEL;
    var PL = global.GVC_PIPELINE, MK = global.GVC_MARKETS;
    var today = W.today(), f = { market: '', q: '', archived: false }, S = null, rows = [], houses = {}, jobs = [], leads = null, pipe = [], pipeFailed = false;
    host.classList.add('nd');
    host.innerHTML = '<p class="nd-head" id="ndHead">' + (SK ? '<span class="skel-bar skel-head" aria-hidden="true"></span>' : '') + '</p>' +
      '<div class="nd-bar"><label class="search nd-q"><input id="ndQ" type="search" placeholder="Search developments" aria-label="Search developments"></label>' +
      '<div class="seg mkt" role="group" aria-label="Market" id="ndMkt" hidden></div>' +
      '<label class="nd-arch" id="ndArchL" hidden><input type="checkbox" id="ndArch"> Show archived</label></div>' +
      '<section class="card nd-link" id="ndLink" hidden><h3>To link</h3><ul id="ndLinkL"></ul></section>' +
      '<div id="ndList"></div><p class="nd-foot" id="ndFoot"></p>';
    var $ = function (id) { return host.querySelector('#' + id); };
    if (SK) SK.show($('ndList'), 'dev', 6);

    function rest(path) { return P.call('/rest/v1' + path); }
    function errN(j) { return (j.match || []).filter(function (m) { return S.errorInScope(m, j); }).length; }
    function build() {
      // an NJ or FL agent sees their own state's developments whatever their status (S.inList would cut a paused or finished one); everyone else as before
      var seen = S.devStates ? function (j) { return !j.archived && S.devStates.indexOf(j.market) !== -1; } : S.inList;
      jobs = rows.map(function (r) { return devJob(r, r.house_listing_id ? houses[r.house_listing_id] : null, today); }).filter(seen);
    }
    function paintMarkets() {
      var mk = S.markets, all = ['NYC', 'NJ', 'FL'], btns = null;
      if (mk === null) btns = [['', 'All']].concat(all.map(function (m) { return [m, m]; }));
      else if (mk.length > 1) btns = [['', mk.length === 2 ? 'Both' : 'All']].concat(all.filter(function (m) { return mk.indexOf(m) !== -1; }).map(function (m) { return [m, m]; }));
      $('ndMkt').innerHTML = btns ? btns.map(function (b) { return '<button type="button" aria-pressed="' + (b[0] === f.market) + '" data-v="' + b[0] + '">' + b[1] + '</button>'; }).join('') : '';
      $('ndMkt').hidden = !btns;
      $('ndArchL').hidden = !S.archived;
    }
    function pass(j) {
      return (!f.market || j.market === f.market) && (!f.q || (j.name + ' ' + j.town).toLowerCase().indexOf(f.q) !== -1);
    }
    var byNext = function (a, b) {
      if (!!b.overdue !== !!a.overdue) return b.overdue ? 1 : -1;
      var x = a.next && a.next.on || '9999', y = b.next && b.next.on || '9999';
      return x < y ? -1 : x > y ? 1 : a.name.localeCompare(b.name);
    };
    // a completion date that has gone by (the Facts card's reading of "Q1 2026", "2027" and the like)
    function passed(c) { var F = global.GVC_JP && global.GVC_JP.devFacts, e = F && F.completionEnd(c); return !!e && e < W.today(); }
    var stall = null;
    var freshHtml = function (r) {
      if (stall) return '';   // the read itself has stopped: no line says how fresh it is
      var fr = PL.freshness(r, new Date());
      return fr.text ? '<span class="nd-fresh' + (fr.stale ? ' stale' : '') + '">' + esc(fr.text) + '</span>' : '';
    };
    /* the pipeline's own section word, as plain muted text ("Pipeline list: Imminent"); nothing when it only repeats the group the
       line sits in (the section Pause under Paused). A paused development whose line says Imminent keeps it: that disagreement is meant to show */
    var SAME = { paused: ['pause', 'paused'], finished: ['finished'], archived: ['archived'] };
    function fromHtml(section, group) {
      var w = String(section || '').trim();
      if (!w || (SAME[group] || []).indexOf(w.toLowerCase()) !== -1) return '';
      return '<span class="nd-from">Pipeline list: ' + esc(w) + '</span>';
    }
    /* a development the pipeline also lists: its section word, its target when the workspace has no next step, how fresh the line is */
    function feedHtml(j, lines, group) {
      if (!lines || !lines.length) return '';
      var lead = lines.slice().sort(function (a, b) { return String(b.touched_at || '') < String(a.touched_at || '') ? -1 : 1; })[0];
      var win = j.next ? '' : lines.map(function (r) { return PL.windowWords(r, today); }).filter(Boolean)[0] || '';
      var parts = [fromHtml(lead.section, group), win ? '<span class="nd-win">' + esc(win) + '</span>' : '', freshHtml(lead)].filter(Boolean);
      return parts.length ? '<p class="nd-feed">' + parts.join('<span class="sr"> · </span>') + '</p>' : '';
    }
    /* a pipeline-only line: no lifeline, no job page (it has none), a lighter row */
    function lineHtml(r, group) {
      var town = [r.town, r.units > 0 ? r.units + (+r.units === 1 ? ' home' : ' homes') : ''].filter(Boolean).join(' · ');
      var win = PL.windowWords(r, today) || 'No target given', nc = !PL.confirmed(r, new Date());
      return '<li class="nd-pl" data-line="' + esc(r.asana_gid) + '"><div class="nd-pl-name"><span>' + esc(r.name) + '</span>' + (town ? '<small>' + esc(town) + '</small>' : '') + '</div>' +
        '<div class="nd-pl-when">' + fromHtml(r.section, group) + '<span class="nd-win' + (win === 'Target passed' || win === 'No target given' ? ' passed' : '') + '">' + esc(win) + '</span></div>' +
        '<div class="nd-pl-age">' + freshHtml(r) + (nc ? '<span class="nd-nc">Not confirmed</span>' : '') + '</div></li>';
    }
    function itemHtml(it, group) { return it.job ? rowHtml(it.job, it.lines, group) : lineHtml(it.line, group); }
    function rowHtml(j, lines, group) {
      var e = S.errors !== 'none' ? errN(j) : 0;
      var town = [j.town, j.market].filter(Boolean).join(', ');
      return '<li class="nd-row" data-slug="' + esc(j.slug) + '">' +
        '<div class="nd-name"><a href="../' + esc(j.href) + '">' + esc(j.name) + '</a>' + (town ? '<small>' + esc(town) + '</small>' : '') + feedHtml(j, lines, group) +
        (S.syncs && global.GVC_SYNCB ? '<div class="nd-sync">' + global.GVC_SYNCB(W.syncOf(j)) + '</div>' : '') + '</div>' +
        '<div class="nd-life">' + lifeline(j) + '<p class="nd-now">' + esc(j.stage) +
        (j.next ? ' · <span' + (j.next.overdue ? ' class="over"' : '') + '>' + esc(j.next.label) + (j.next.on ? ', ' + esc(fmt(j.next.on)) + (j.next.overdue ? ', overdue' : '') : '') + '</span>' : '') + '</p></div>' +
        '<div class="nd-units">' + (j.unitsWord ? esc(j.unitsWord) : '<span class="soft">Units not set</span>') + (PL.homesWord(lines) ? '<small>' + esc(PL.homesWord(lines)) + '</small>' : '') + '</div>' +
        '<div class="nd-done">' + (j.completion ? '<small>Completion</small>' + esc(j.completion) + (passed(j.completion) ? ' <span class="nd-past">passed</span>' : '') : '') + '</div>' +
        '<div class="nd-err">' + (e ? esc(e + (e === 1 ? ' error' : ' errors')) : '') + '</div></li>';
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
    function headline(list) {
      var lead = leadSentence(list), h = headlineOf(list);
      return lead ? h + ' ' + esc(lead) : h;
    }
    function headlineOf(list) {
      var act = list.filter(function (j) { return j.status === 'active'; });
      if (!act.length) return 'No active developments.';
      // an NJ or FL agent hears only how many homes are left, in those words: no overdue clause, no next step
      if (S.devStates) {
        var au = act.filter(function (j) { return j.units && +j.units.total > 0; });
        if (!au.length) return 'Units not set yet.';
        var al = au.reduce(function (n, j) { return n + (+j.units.left || 0); }, 0);
        return al + ' unit' + (al === 1 ? '' : 's') + ' left across ' + au.length + ' development' + (au.length === 1 ? '' : 's') + '.';
      }
      // how many developments have work past its date (not how many Asana tasks: an old project's open tasks would swamp it)
      var over = act.filter(function (j) { return j.overdue > 0; }).length;
      var withU = act.filter(function (j) { return j.units && +j.units.total > 0; });
      var left = withU.reduce(function (n, j) { return n + (+j.units.left || 0); }, 0);
      var nx = act.filter(function (j) { return j.upcoming; }).sort(function (a, b) { return a.upcoming.on < b.upcoming.on ? -1 : a.upcoming.on > b.upcoming.on ? 1 : 0; })[0];
      var parts = [];
      parts.push(over ? '<b class="over">Overdue work at ' + over + ' development' + (over === 1 ? '' : 's') + '</b>' : 'Nothing overdue');
      if (withU.length) parts.push(left + ' unit' + (left === 1 ? '' : 's') + ' left across ' + withU.length + ' development' + (withU.length === 1 ? '' : 's'));
      if (nx) parts.push('Next: ' + esc(nx.upcoming.label) + ' at ' + esc(nx.name) + ', ' + esc(fmt(nx.upcoming.on)));
      return parts.join('. ') + '.';
    }
    function render() {
      var shown = jobs.filter(function (j) { return (f.archived || !j.archived) && pass(j); });
      var live = pipe.filter(function (r) {
        return (f.archived || PL.sectionKind(r.section) !== 'archived') && (!S.devStates || S.devStates.indexOf(r.state) !== -1) &&
          (!f.market || r.state === f.market) && (!f.q || (r.name + ' ' + (r.town || '')).toLowerCase().indexOf(f.q) !== -1);
      });
      stall = PL.stalled(pipe, new Date());
      $('ndHead').innerHTML = headline(jobs.filter(function (j) { return !f.market || j.market === f.market; }));
      var G = PL.group(shown, live, { order: MK.devOrder(), first: S.markets || [], sort: byNext });
      var oneState = !!S.devStates && S.devStates.length === 1;
      var note = pipeFailed ? 'The pipeline list couldn\'t be read' : stall ? 'The pipeline list hasn\'t been read since ' + stall.since : '';
      $('ndList').innerHTML = (note ? '<p class="nd-stall" role="status">' + esc(note) + '</p>' : '') + G.map(function (g) {
        var name = g.code ? MK.name(g.code) : 'No state yet', counts = PL.stateCounts(g);
        var head = oneState ? '' : '<div class="nd-sh"><h2>' + esc(name) + '</h2>' + (counts ? '<span class="nd-sc">' + esc(counts) + '</span>' : '') + '</div>';
        var under = g.under.length ? '<section class="card nd-group" data-group="active" data-collapse="off"><h3 class="sr">Under way</h3><ul class="nd-rows">' + g.under.map(function (it) { return itemHtml(it, 'under'); }).join('') + '</ul></section>' : '';
        var inPipe = g.pipeline.length ? '<section class="card nd-group nd-pipe" data-group="pipeline" data-collapse="off"><h3 class="nd-sub">In the pipeline <span class="n">' + g.pipeline.length + '</span></h3><ul class="nd-rows">' +
          g.pipeline.map(function (r) { return lineHtml(r, 'pipeline'); }).join('') + '</ul></section>' : '';
        var folded = FOLDED.map(function (k) {
          var list = g[k[0]];
          return list.length ? '<details class="card nd-group" data-group="' + k[0] + '"><summary>' + esc(k[1]) + ' <span class="n">' + list.length + '</span></summary><ul class="nd-rows">' + list.map(function (it) { return itemHtml(it, k[0]); }).join('') + '</ul></details>' : '';
        }).join('');
        return '<div class="nd-state" data-state="' + esc(g.code || '') + '">' + head + under + inPipe + folded + '</div>';
      }).join('') || '<div class="card empty">' + (jobs.length || pipe.length ? 'Nothing matches these filters.' : 'No developments yet.') + '</div>';
      var n = shown.length;
      $('ndFoot').textContent = n + ' development' + (n === 1 ? '' : 's');
      var tl = S.devStates ? [] : W.taskFlags(jobs.filter(function (j) { return j.status === 'active' && !j.archived; }));
      $('ndLink').hidden = !tl.length;
      $('ndLinkL').innerHTML = tl.map(function (t) { return '<li><a href="../' + esc(t.href) + '">' + esc(t.job) + '</a><span>' + esc(t.text) + '</span></li>'; }).join('');
      if (SK) SK.done($('ndList'));
    }
    $('ndMkt').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      this.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); });
      f.market = b.dataset.v; render();
    });
    $('ndQ').addEventListener('input', function () { f.q = this.value.trim().toLowerCase(); if (S) render(); });
    $('ndArch').addEventListener('change', function () { f.archived = this.checked; if (S) render(); });

    return Promise.all([
      P.whoAmI().then(function (w) { return global.GVC_SEES.of(w); }, function () { return global.GVC_SEES.of(null); }),
      rest('/dev_projects?select=' + COLS),
      // the pipeline is a bonus: a read that fails only says so, and the developments still draw
      rest('/dev_pipeline?select=' + PIPE_COLS + '&gone_at=is.null&order=asana_gid&limit=300').then(function (x) { return x || []; }, function () { pipeFailed = true; return []; })
    ]).then(function (r) {
      S = r[0]; rows = r[1] || []; pipe = r[2] || [];
      var ids = rows.map(function (x) { return x.house_listing_id; }).filter(Boolean);
      return Promise.all([ids.length ? rest('/properties?select=id,match&id=in.(' + ids.map(encodeURIComponent).join(',') + ')') : [], readLeads()]);
    }).then(function (r) {
      var hs = r[0]; leads = r[1];
      houses = {}; (hs || []).forEach(function (h) { houses[h.id] = h; });
      build(); paintMarkets(); render();
      if (global.GVC_WORDS) global.GVC_WORDS.tidy(host);
      // the side panel's Errors count, as the Errors page counts: live developments only
      return { jobs: jobs, errors: jobs.filter(function (j) { return W.isLiveDev(j); }).reduce(function (n, j) { return n + errN(j); }, 0) };
    }, function (e) {
      if (SK) SK.done($('ndList'));
      // the shell's plain line (a dropped connection or a fault in the page's code is never shown as code); what the database said still is
      global.GVC_SHELL.couldntLoad({ host: $('ndList'), title: 'The developments couldn\'t load', e: e, needs: ['GVC_PROPS', 'GVC_WS', 'GVC_SEES', 'GVC_DEVMS', 'GVC_JP', 'GVC_PIPELINE'] });
      throw e;
    });
  }

  global.GVC_NEWDEV = { mount: mount, devJob: devJob, unitsWord: unitsWord, COLS: COLS };
})(window);
