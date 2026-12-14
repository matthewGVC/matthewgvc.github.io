/* ============================================================
   NEW DEV BOARD — every development at a glance (new-dev plan, A5; Matt 2026-12-14: "big picture
   goes for everyone that can see new devs").

     GVC_NEWDEV.mount(host)    → draws the board into host; a skeleton until the data arrives
     GVC_NEWDEV.devJob(row, house, today) → the job who-sees and the board read (pure; the tests use it)

   One row per development: name and town, a six-phase lifeline (Land & plans, Design, Launch, Selling,
   Build, Done: GVC_DEVMS.phases), what is next and when, units left, completion, and the Errors count
   the person sees. A headline sentence above says what's overdue, how many units are left and what's
   next. Active developments first (overdue, then by next date); Possible returns and Finished below,
   folded. A development with no milestones says "Not tracked yet", never six empty bars.
   Reads: dev_projects (the columns below), then properties id,match for one-house developments.
   Needs: property-library.js, who-sees.js, dev-build.js, dev-milestones.js, workspace-data.js, skeleton.js.
   ============================================================ */
(function (global) {
  'use strict';
  var COLS = 'id,slug,label,market,status,facts,overview,milestones,match,next_milestone,house_listing_id,drive_folder,folder_state,asana_project_gid,archived_at,version';
  var GROUPS = [['active', 'Active'], ['dormant', 'Possible returns'], ['finished', 'Finished'], ['archived', 'Archived']];
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var day = function (s) { return s ? String(s).slice(0, 10) : null; };
  function fmt(s) { if (!s) return ''; var d = new Date(day(s) + 'T12:00:00'); return d.getDate() + ' ' + MON[d.getMonth()]; }

  /* the units in words: "4 of 8 left" for a building, the house's state for a one-house development */
  function unitsWord(row, u) {
    var M = global.GVC_DEVMS;
    if (!u || !(+u.total > 0)) return null;
    if (M.kindOf(row) === 'sfh' && +u.total === 1) return +u.sold ? 'Sold' : +u.contract ? 'In contract' : +u.listed ? 'For sale' : 'Not listed yet';
    return u.left + ' of ' + u.total + ' left';
  }

  function devJob(row, house, today) {
    var M = global.GVC_DEVMS, W = global.GVC_WS;
    var ov = row.overview || {}, u = ov.units || null, facts = row.facts || {}, nm = row.next_milestone || {}, ms = row.milestones || {};
    var match = W.activeMatch(row.match);
    if (house) match = match.concat(W.activeMatch(house.match).map(function (m) { return Object.assign({}, m, { owner: { id: house.id, table: 'properties' } }); }));
    // next: the earliest open work item with a date (Asana's schedule), else the next milestone
    var open = (ov.open || []).filter(function (x) { return x && x.on; });
    var next = open[0] ? { label: open[0].label, on: day(open[0].on) } : null;
    if (!next && nm.key && W.DEV_LABEL[nm.key] && !(ms[nm.key] && ms[nm.key].done)) next = { label: W.DEV_LABEL[nm.key], on: day(nm.dueOn) };
    if (next) next.overdue = !!(next.on && next.on < today);
    var overdue = open.length ? open.filter(function (x) { return day(x.on) < today; }).length : next && next.overdue ? 1 : 0;
    // the first thing still ahead (the headline's next): an open item not yet due, else a next that isn't overdue
    var ahead = open.filter(function (x) { return day(x.on) >= today; })[0];
    var upcoming = ahead ? { label: ahead.label, on: day(ahead.on) } : next && next.on && !next.overdue ? next : null;
    var cTotal = nm.construction ? Number(nm.construction.total) : 0;
    var flags = [];
    var status = row.archived_at ? 'archived' : row.status || 'active';
    if (status === 'active') {   // only an active development asks to be linked
      if (row.folder_state === 'unlinked') flags.push({ t: 'Link folder', k: 'link' });
      if (row.folder_state === 'broken') flags.push({ t: 'Relink folder', k: 'relink' });
    }
    return {
      type: 'development', id: row.id, slug: row.slug, name: row.label || row.slug, market: row.market || '', status: status,
      archived: !!row.archived_at, closed: false, stage: M.stageWord(row), phase: M.currentPhase(row), phases: M.phases(row),
      town: facts.town || '', completion: facts.completion || '', units: u, unitsWord: unitsWord(row, u),
      next: next, upcoming: upcoming, overdue: overdue, construction: cTotal > 0 ? { done: Number(nm.construction.done) || 0, total: cTotal } : null,
      match: match, flags: flags, href: 'job/?dev=' + encodeURIComponent(row.slug),
      asanaUrl: row.asana_project_gid && /^\d+$/.test(String(row.asana_project_gid)) ? 'https://app.asana.com/0/' + row.asana_project_gid : null,
      folderState: row.folder_state, version: row.version
    };
  }

  /* the six-segment lifeline; the current segment carries the next step */
  function lifeline(j) {
    if (j.phase < 0) return '<div class="nd-line nd-none">Not tracked yet</div>';
    var segs = j.phases.map(function (p, i) {
      var cur = i === j.phase && p.state !== 'done', note = '';
      if (cur && j.next) note = '<span class="nd-step' + (j.next.overdue ? ' over' : '') + '">' + esc(j.next.label) + (j.next.on ? '<span class="sr"> · </span><small>' + esc(fmt(j.next.on)) + (j.next.overdue ? ', overdue' : '') + '</small>' : '') + '</span>';
      if (p.key === 'build' && j.construction) note += '<span class="nd-build">' + esc(j.construction.done + ' of ' + j.construction.total) + '</span>';
      var word = p.state === 'done' ? 'done' : p.state === 'progress' ? 'in progress' : 'not started';
      return '<li class="nd-seg ' + p.state + (cur ? ' cur' : '') + '"><i aria-hidden="true"></i><b>' + esc(p.name) + '</b><span class="sr">: ' + word + '</span>' + note + '</li>';
    }).join('');
    return '<ol class="nd-line" aria-label="Phases">' + segs + '</ol>';
  }

  function mount(host) {
    var P = global.GVC_PROPS, W = global.GVC_WS, SK = global.GVC_SKEL;
    var today = W.today(), f = { market: '', q: '', archived: false }, S = null, rows = [], houses = {}, jobs = [];
    host.classList.add('nd');
    host.innerHTML = '<p class="nd-head" id="ndHead"></p>' +
      '<div class="nd-bar"><label class="search nd-q"><input id="ndQ" type="search" placeholder="Search developments" aria-label="Search developments"></label>' +
      '<div class="seg mkt" role="group" aria-label="Market" id="ndMkt" hidden></div>' +
      '<label class="nd-arch" id="ndArchL" hidden><input type="checkbox" id="ndArch"> Show archived</label></div>' +
      '<section class="card nd-link" id="ndLink" hidden><h3>To link</h3><ul id="ndLinkL"></ul></section>' +
      '<div id="ndList"></div><p class="nd-foot" id="ndFoot"></p>';
    var $ = function (id) { return host.querySelector('#' + id); };
    if (SK) SK.show($('ndList'), 'row', 6);

    function rest(path) { return P.call('/rest/v1' + path); }
    function errN(j) { return (j.match || []).filter(function (m) { return S.errorInScope(m, j); }).length; }
    function build() {
      jobs = rows.map(function (r) { return devJob(r, r.house_listing_id ? houses[r.house_listing_id] : null, today); }).filter(S.inList);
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
    function rowHtml(j) {
      var e = S.errors !== 'none' ? errN(j) : 0;
      var town = [j.town, j.market].filter(Boolean).join(', ');
      return '<li class="nd-row" data-slug="' + esc(j.slug) + '">' +
        '<div class="nd-name"><a href="../' + esc(j.href) + '">' + esc(j.name) + '</a>' + (town ? '<small>' + esc(town) + '</small>' : '') +
        (S.syncs && global.GVC_SYNCB ? '<div class="nd-sync">' + global.GVC_SYNCB(W.syncOf(j)) + '</div>' : '') + '</div>' +
        '<div class="nd-life">' + lifeline(j) + '<p class="nd-now">' + esc(j.phase < 0 ? 'Not tracked yet' : j.stage) +
        (j.next ? ' · <span' + (j.next.overdue ? ' class="over"' : '') + '>' + esc(j.next.label) + (j.next.on ? ', ' + esc(fmt(j.next.on)) + (j.next.overdue ? ', overdue' : '') : '') + '</span>' : '') + '</p></div>' +
        '<div class="nd-units">' + (j.unitsWord ? esc(j.unitsWord) : '<span class="soft">Units not set</span>') + '</div>' +
        '<div class="nd-done">' + (j.completion ? '<small>Completion</small>' + esc(j.completion) : '') + '</div>' +
        '<div class="nd-err">' + (e ? esc(e + (e === 1 ? ' error' : ' errors')) : '') + '</div></li>';
    }
    function headline(list) {
      var act = list.filter(function (j) { return j.status === 'active'; });
      if (!act.length) return 'No active developments.';
      var over = act.reduce(function (n, j) { return n + j.overdue; }, 0);
      var withU = act.filter(function (j) { return j.units && +j.units.total > 0; });
      var left = withU.reduce(function (n, j) { return n + (+j.units.left || 0); }, 0);
      var nx = act.filter(function (j) { return j.upcoming; }).sort(function (a, b) { return a.upcoming.on < b.upcoming.on ? -1 : a.upcoming.on > b.upcoming.on ? 1 : 0; })[0];
      var parts = [];
      parts.push(over ? '<b class="over">' + over + ' overdue</b>' : 'Nothing overdue');
      if (withU.length) parts.push(left + ' unit' + (left === 1 ? '' : 's') + ' left across ' + withU.length + ' development' + (withU.length === 1 ? '' : 's'));
      if (nx) parts.push('next: ' + esc(nx.upcoming.label) + ' at ' + esc(nx.name) + ', ' + esc(fmt(nx.upcoming.on)));
      return parts.join('. ').replace(/\. next/, '. Next') + '.';
    }
    function render() {
      var shown = jobs.filter(function (j) { return (f.archived || !j.archived) && pass(j); });
      $('ndHead').innerHTML = headline(jobs.filter(function (j) { return !f.market || j.market === f.market; }));
      $('ndList').innerHTML = GROUPS.map(function (g) {
        var list = shown.filter(function (j) { return j.status === g[0]; }).sort(byNext);
        if (!list.length) return '';
        var ul = '<ul class="nd-rows">' + list.map(rowHtml).join('') + '</ul>';
        if (g[0] === 'active') return '<section class="card nd-group" data-group="active"><h2 class="sr">Active</h2>' + ul + '</section>';
        return '<details class="card nd-group" data-group="' + g[0] + '"><summary>' + esc(g[1]) + ' <span class="n">' + list.length + '</span></summary>' + ul + '</details>';
      }).join('') || '<div class="card empty">' + (jobs.length ? 'Nothing matches these filters.' : 'No developments yet.') + '</div>';
      var n = shown.length;
      $('ndFoot').textContent = n + ' development' + (n === 1 ? '' : 's');
      var tl = W.taskFlags(jobs.filter(function (j) { return j.status === 'active' && !j.archived; }));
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
      rest('/dev_projects?select=' + COLS)
    ]).then(function (r) {
      S = r[0]; rows = r[1] || [];
      var ids = rows.map(function (x) { return x.house_listing_id; }).filter(Boolean);
      return ids.length ? rest('/properties?select=id,match&id=in.(' + ids.map(encodeURIComponent).join(',') + ')') : [];
    }).then(function (hs) {
      houses = {}; (hs || []).forEach(function (h) { houses[h.id] = h; });
      build(); paintMarkets(); render();
      if (global.GVC_WORDS) global.GVC_WORDS.tidy(host);
      return { jobs: jobs, errors: jobs.reduce(function (n, j) { return n + errN(j); }, 0) };
    }, function (e) {
      if (SK) SK.done($('ndList'));
      $('ndList').innerHTML = '<div class="card empty"><b>The developments couldn\'t load</b>' + esc(e && e.message || '') + '</div>';
      throw e;
    });
  }

  global.GVC_NEWDEV = { mount: mount, devJob: devJob, unitsWord: unitsWord, COLS: COLS };
})(window);
