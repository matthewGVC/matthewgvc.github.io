/* ============================================================
   WORKSPACE SHELL — the side panel, banner and footer of every /workspace/ page
   (the 2026-12 redesign's frame, wired to real state). On a computer a left
   panel: brand, search, the nav (Overview · Resell · New Dev · Calendar · Cheat Sheet · Errors · Tools,
   Errors with its count), the Elliman / Asana / Drive sync rows, Sync now and
   the account. 1100 px and below it folds to a rail of icons; on a phone it is
   a top bar with the nav as a tab bar along the bottom. The footer keeps
   Listing rules and Tasks. Icons: Phosphor (assets/vendor/phosphor).

     <body data-nav="overview|resell|newdev|calendar|cheat|job|match|tools" data-page="overview|resell|newdev|calendar|cheat|building|match|tools|job|guide|add-place|site" data-root="./ or ../">
                                Stage 8 (who sees what): the nav is drawn empty, then from GVC_SEES.of(whoAmI()).nav;
                                mount() hides <main> until whoAmI resolves and, when data-page isn't in the person's
                                pages, leaves it hidden and puts "This page isn't part of your workspace." beside it
                                (a page with no data-page is never gated; no role, a failed check or nobody signed in
                                shows <main> so the page's own Sign in or "not on the team" card appears).
                                shell.paintMe() redraws the nav and re-runs the gate.
     const shell = GVC_SHELL.mount({ onSynced, onDrive, noDrive })   after the page's markup
                                noDrive: the page never needs Drive (Errors, Tools): the
                                Drive row still shows its state, but no read-only banner
     shell.setSync(health)      health from GVC_WS.syncHealth(); updates the
                                sync button's title and the DE pill (its hover
                                says when it last synced)
     shell.setAsana(health)     the same for GVC_WS.asanaStatus() (Asana pill: "Synced 4 min ago")
     GVC_SHELL.syncWords(r)     POST /sync's { ok, asana, de } in one plain line,
                                each part read on its own (ok is false whenever
                                Asana has no token, even when DE synced)
     shell.driveState()         → Promise<'connected'|'needs-click'|…> (GVC_DRIVE)
     The search (Ctrl K, the header's button) is one function, searchBox(): the pop-up, and on an agent's phone the box that opens the Overview.
                                For the people whose New Dev board has them it ends with what is coming to market nearby (nearby.js, dev-pipeline.js,
                                both fetched on the first search)
     GVC_SHELL.helper(method, path, body) → the desktop helper's JSON, or
                                throws "The helper isn't running on this PC."
     GVC_SHELL.onTeam()         → Promise<true|false|null>: false when the
                                signed-in account has no role on the team list
                                (whoAmI().role empty), so a page says so
                                instead of an empty "all clear" (tune-up B5);
                                null when the team list couldn't be read
                                (whoAmI().checkFailed), or nothing answered; true
                                when it has a role, or when whoAmI fails for
                                any other reason (the page's own read then
                                says what went wrong)
     GVC_SHELL.NOT_ON_TEAM      what those pages say when it's false
     GVC_SHELL.CANT_CHECK       what they say when it's null
     shell.setErrors(n)         the Errors count beside the nav item (the Errors page
                                sets it; other pages show the last count seen)
     shell.readRentals(jobs)    one read behind the words "Also for rent" (the Overview, Resell); shell.rentals holds the rows, and the search uses them
     GVC_SHELL.missing(needs)   which of the page's scripts (global names) didn't arrive; a page checks before it starts
     GVC_SHELL.couldntLoad({ host, hide, title, e, needs })
                                a page that can't draw says so in plain words (a script that didn't arrive, a fault in its own code,
                                a dropped connection), never as code; what the database said is still shown as it is
     GVC_ICON(name)             the older inline line icons (still used by pages)
     GVC_ESC(text)              HTML-escapes anything from the database

   Read-only mode (spec §2.9): whenever Drive isn't connected here (phone,
   Safari, another PC, or Chrome before Reconnect) a banner says so; things
   that need Drive check shell.readOnly before acting.
   The panel is kept from page to page by panel-keep.js: mount() takes over the one already on screen when there is one.
   Needs: property-library.js, drive-rules.js, drive.js.
   ============================================================ */
(function (global) {
  'use strict';

  /* the pages' icons by name, drawn with Phosphor (regular, assets/vendor/phosphor) */
  var ICONS = {
    folder: 'folder', link: 'link', sync: 'arrows-clockwise', search: 'magnifying-glass', file: 'file-text', photo: 'image',
    check: 'check', plus: 'plus', arrow: 'arrow-right', alert: 'warning-circle', clock: 'clock', people: 'users', copy: 'copy',
    archive: 'archive', restore: 'arrow-counter-clockwise', more: 'dots-three', cheat: 'clipboard-text'
  };
  function icon(n) { return '<i class="ph ph-' + (ICONS[n] || 'circle') + ' i" aria-hidden="true"></i>'; }
  /* a job's Asana / Drive / DE badges (GVC_WS.syncOf): a tick, a cross or a dash */
  function syncBadges(list) {
    return '<span class="syncb">' + (list || []).map(function (b) {
      var c = b.ok === true ? 'ok' : b.ok === false ? 'no' : 'na';
      return '<span class="sb ' + c + '" title="' + esc(b.src + ': ' + b.why) + '"><i aria-hidden="true">' + (c === 'ok' ? '✓' : c === 'no' ? '✗' : '○') + '</i>' + esc(b.src) +
        '<span class="sr">: ' + esc(b.why) + '</span></span>';
    }).join('') + '</span>';
  }
  /* confirmed agents as headshots (Sydney's note), the name on hover and for screen readers;
     anyone the roster doesn't know prints as a name */
  function faces(ids) {
    var A = global.GVC_AGENT;
    return '<span class="faces">' + (ids || []).map(function (id) {
      var a = A && A(id);
      if (!a) return '<span class="face-n">' + esc(id) + '</span>';
      return '<span class="face" title="' + esc(a.name) + '"><img src="' + esc(a.face) + '" alt="' + esc(a.name) + '" loading="lazy"></span>';
    }).join('') + '</span>';
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  /* a person's home (stage 7, decision 50): where the Overview sends them once per visit instead of staying on it. The menu is
     the same everywhere and the Overview link still opens the Overview. By roster id; one person today (John opens on the Cheat Sheet).
     If a second person ever needs one, this becomes a column. Paths are relative to /workspace/. */
  var HOMES = { 'john-gasdaska': 'cheat-sheet/' };
  function homeOf(rosterId) { return Object.prototype.hasOwnProperty.call(HOMES, rosterId) ? HOMES[rosterId] : null; }

  var HELPER = 'http://localhost:47610', PAIR_KEY = 'gvc.helper.pair';
  function pairCode() { try { return global.localStorage.getItem(PAIR_KEY) || ''; } catch (e) { return ''; } }
  function helper(method, path, body) {
    return fetch(HELPER + path, {
      method: method, headers: { 'content-type': 'application/json', 'x-gvc-pair': pairCode() },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) { return r.json(); }, function () {
      throw new Error('The helper isn\'t running on this PC.');
    });
  }

  var DRIVE_LABEL = {
    connected: ['Drive connected', ''], 'needs-click': ['Reconnect Drive', 'warn'], 'not-connected': ['Connect Drive', 'off'],
    error: ['Drive unavailable', 'warn']
  };

  /* assets/logos/monogram.svg, drawn in the page itself: an image file arrives a moment after the panel, and the logo blinked on every page */
  var LOGO = '<svg class="logo" viewBox="603.7 329.9 792.7 1340.3" aria-hidden="true" focusable="false"><path fill="#00273a" d="M1057.97,1061.9l-6.62-19.22c39.61-16.17,82.73-24.78,126.91-24.78,27.65,0,53.96,2.59,78.33,7.11,7.73,1.45,15.26,3.08,22.58,4.89,30.16,7.48,56.76,17.98,78.56,30.14l-25.27,137.34-11.82-1.68c-8.77-54.3-29.34-94.5-57.9-121.25-5.9-5.51-12.11-10.45-18.63-14.82-25.74-17.25-56.24-25.71-89.46-25.71-35.1,0-68.01,9.55-96.7,27.99ZM1340.87,1479.67l9.29,3.39c-34.56,81.72-98.59,149.14-213.19,149.14-160.96,0-280.6-132.3-280.6-299.13,0-90.88,35.23-167.04,90.49-221.72l24.47,68.35c-12.68,36.81-19.74,80.25-19.74,129.79,0,166,88.47,264.59,214.02,264.59,82.57,0,144.09-43.82,175.26-94.4ZM1215.85,1064.39l-126.38,341.21c-.52,1.39-1.84,2.31-3.32,2.31h-10.23c-1.5,0-2.83-.94-3.34-2.35l-178.09-495.63c-22.12-61.44-54.58-86.31-88.11-91.57-1.74-.27-3.04-1.73-3.04-3.5v-.98c0-1.96,1.59-3.55,3.55-3.55h214.89c1.96,0,3.55,1.59,3.55,3.55v.56c0,1.94-1.57,3.48-3.5,3.54-43.76,1.14-59.32,24.12-41.23,76.76l133.46,385.54c1.09,3.16,5.55,3.19,6.68.05l80.24-221.65M1221.54,1001.87l16.47-45.5c31.48-88.64,1.17-136.62-59.81-138.37-1.93-.06-3.49-1.6-3.49-3.53v-.57c0-1.96,1.59-3.55,3.55-3.55h195.64v7.6c-48.95,4.22-86.93,54.02-116.48,134.2l-19.1,51.58M1209.14,703.75h-231.76c-1.97,0-3.54,1.58-3.54,3.54v.03c0,1.81,1.35,3.31,3.13,3.52,33.24,4.01,86.33,19.84,86.33,70.55v94.55c0,35.16-15.08,62.32-42.43,78.33l7.24,21.03c44.62-10.04,84.59-26.49,113.51-41.83,1.16-.62,1.86-1.81,1.86-3.13v-148.95c0-50.88,28.71-66.64,66.02-70.57,1.81-.21,3.18-1.71,3.18-3.52,0-1.97-1.58-3.54-3.54-3.54ZM724.41,625.75c10.45-143.39,87.57-244.44,209.77-244.44,89.61,0,153.46,59.86,174.23,167.17.28,1.48,1.47,2.64,2.95,2.85l5.95.85c1.89.26,3.65-1.01,3.98-2.9l24.29-138.43c.26-1.5-.44-3.03-1.79-3.75-37.07-19.84-110.85-39.3-191.9-39.3-184.01,0-325.8,126.6-325.8,309.76,0,151.57,110.51,283.27,274.42,304.3l-7.11-19.92c-102.36-31.04-170.24-144.76-170.24-302.1,0-5.12.08-10.22.23-15.26.21-6.36.54-12.65,1.01-18.83Z"/></svg>';

  var mounted = false;
  function mount(opts) {
    opts = opts || {};
    mounted = true;
    var doc = global.document, body = doc.body, root = body.dataset.root || './', nav = body.dataset.nav || '';
    var P = global.GVC_PROPS, D = global.GVC_DRIVE;
    var cur = function (k) { return k === nav ? ' aria-current="page"' : ''; };

    var ph = function (n) { return '<i class="ph ph-' + n + '" aria-hidden="true"></i>'; };
    var NAV = [['overview', 'Overview', 'squares-four', ''], ['resell', 'Resell', 'house-line', 'jobs/'], ['newdev', 'New Dev', 'buildings', 'new-dev/'],
      ['calendar', 'Calendar', 'calendar-blank', 'calendar/'], ['cheat', 'Cheat Sheet', 'clipboard-text', 'cheat-sheet/'],
      ['match', 'Errors', 'warning-circle', 'match/'], ['tools', 'Tools', 'wrench', 'tools/'], ['site', 'Builds', 'hard-hat', 'site/']], MORE = ['more', 'More', 'dots-three-circle', 'more/'];   // More: a phone's last tab (who-sees.js `under`)
    body.classList.add('ws');

    // the first Tab stop: straight past the panel to the page
    var main = doc.querySelector('main');
    var skip = doc.createElement('a');
    skip.className = 'skip-link'; skip.textContent = 'Skip to content';
    if (main) { if (!main.id) main.id = 'wsMain'; main.tabIndex = -1; skip.href = '#' + main.id; }
    body.insertBefore(skip, body.firstChild);

    var markup = function (root) { return '<a class="ph-back ph-only" id="wsBack" href="' + root + '" hidden>' + ph('caret-left') + 'Back</a><span class="ph-title ph-only" id="wsTitle" aria-hidden="true"></span><a class="brand" href="' + root + '">' + LOGO + '<span class="brand-t"><b>GVC Workspace</b><small>The GVC Team</small></span><span class="beta" title="The workspace is still being built">Beta</span></a>' +
      '<button class="search-btn" type="button" id="wsSearchBtn" title="Search any address (Ctrl K)">' + ph('magnifying-glass') + '<span class="search-l">Search any address</span><kbd>Ctrl K</kbd><span class="sr">Search addresses</span></button>' +
      '<nav class="nav" aria-label="Main"></nav>' +   // drawn by drawNav() once whoAmI says who is here
      // the sync rows; on the rail and the phone they fold behind one button with the worst state's dot
      '<button class="sync-mini" type="button" id="wsSyncMini" aria-expanded="false" aria-controls="wsSyncBox" title="Sync" hidden>' + ph('cloud') + '<span class="dot"></span><span class="sync-mini-l">Sync</span></button>' +
      '<div class="side-sync" id="wsSyncBox" hidden><div class="side-label">Sync</div>' +
      // the DE and Asana sync rows, the last sync on hover (Matt, 10-23); ids kept from the footer days
      '<div class="sync-row">' + ph('storefront') + '<span class="nm"><b>Elliman</b><span class="pill-ok off" id="wsFootSync" title="Elliman sync status loading">Checking</span></span></div>' +
      '<div class="sync-row">' + ph('check-square') + '<span class="nm"><b>Asana</b><span class="pill-ok off" id="wsFootAsana" title="Asana sync status loading">Checking</span></span></div>' +
      '<div class="sync-row" id="wsDriveRow">' + ph('google-drive-logo') + '<span class="nm"><b>Drive</b><button class="pill-ok off" type="button" id="wsDrive">Checking</button></span></div>' +
      '<button class="side-btn" type="button" id="wsSync" title="Sync now: Asana, then DE">' + ph('arrows-clockwise') + '<span id="wsSyncL">Sync now</span></button></div>' +
      '<div class="side-foot"><button class="me" type="button" id="wsMe" title="Signed in" aria-haspopup="true"><span class="av" id="wsMeAv">·</span></button></div>'; };
    var tab = function (n, root, mark, cls) { return '<a' + (cls ? ' class="' + cls + '"' : '') + ' href="' + root + n[3] + '"' + mark + ' title="' + n[1] + '" data-nav="' + n[0] + '">' + ph(n[2]) + '<span>' + n[1].replace(' Sheet', '<span class="nx"> Sheet</span>') + '</span></a>'; };   // "Cheat" alone on the phone's tab bar
    // the panel as this person left it on the last page, already on screen (panel-keep.js); else a new one
    var KEEP = global.GVC_PANEL, tpl = markup('') + NAV.concat([MORE]).map(function (n) { return tab(n, '', ''); }).join(''), top = KEEP && KEEP.take(tpl), drawnFor;   // drawnFor: undefined until who is here is known
    if (!top) {
      top = doc.createElement('header');
      top.className = 'top';
      top.innerHTML = markup(root);
      body.insertBefore(top, skip.nextSibling);
    }
    if (KEEP) global.addEventListener('pagehide', function () { KEEP.keep(top, root, tpl, drawnFor); });

    var banner = doc.createElement('div');
    banner.className = 'banner'; banner.hidden = true; banner.setAttribute('role', 'status');
    top.after(banner);

    var foot = doc.createElement('footer');
    foot.className = 'foot';
    foot.innerHTML = '<nav class="foot-links" aria-label="More"><a href="' + root + 'guide/" data-foot="guide">How we name and file</a><a href="' + root + '../listing-rules/">Listing rules</a><a href="' + root + 'platforms/" data-foot="platforms">Platforms we use</a><a href="' + root + 'deals/" data-foot="deals" hidden>Track record</a><a href="' + root + '#tasks" data-foot="tasks">Tasks</a><a href="mailto:matthew@gvcrealestateteam.com" id="askMatt">Ask Matt</a><span id="askAt" role="status"></span></nav>' +
      '<span>The GVC Team · Douglas Elliman</span>';
    body.appendChild(foot);
    // a computer with no mail app opens nothing for an email link: the address itself is shown too
    foot.querySelector('#askMatt').addEventListener('click', function () { foot.querySelector('#askAt').textContent = 'Email matthew@gvcrealestateteam.com'; });

    /* ---------- who is here: the nav, the sync rows and the page gate (stage 8) ---------- */
    var navEl = top.querySelector('.nav'), pageKey = body.dataset.page || '', refuse = null, sees = null;
    var allIds = NAV.map(function (n) { return n[0]; });
    function drawNav(ids) {
      var list = (ids || []).map(function (id) { return NAV.filter(function (n) { return n[0] === id; })[0]; }).filter(Boolean);
      // on a phone the last tab is More: what is under it is in this list too, for a computer's menu, and steps aside there (.ph-off)
      var under = sees ? sees.under : null;
      if (under && list.length) list.push(MORE);
      // the same tabs already there (a kept panel, a second look at who is here) stay as they are
      var there = [].map.call(navEl.children, function (a) { return a.getAttribute('data-nav'); }).join();
      if (!list.length || there !== list.map(function (n) { return n[0]; }).join()) navEl.innerHTML = list.map(function (n) { return tab(n, root, cur(n[0]), n === MORE ? 'ph-only' : under && under.indexOf(n[0]) !== -1 ? 'ph-off' : ''); }).join('');
      body.classList.toggle('has-more', !!(under && list.length));   // More then holds what the footer does
      if (KEEP) KEEP.back(top, root);
      paintErrors(errCount);
      if (pageKey === 'more') drawMore(under || []);
    }
    /* the More page (workspace/more/): the tabs a phone has no room for, then the footer's links, by the footer's own rules */
    var FOOT_ICON = { guide: 'text-aa', platforms: 'squares-four', deals: 'trophy', tasks: 'list-checks', askMatt: 'envelope-simple' };
    function drawMore(under) {
      var host = doc.getElementById('moreList'); if (!host) return;
      footLinks();
      var row = function (href, icon, name, key, n) { return '<a class="mo" href="' + esc(href) + '" data-more="' + key + '"><span class="mo-i">' + ph(icon) + '</span><b>' + esc(name) + '</b>' + (n ? '<span class="mo-n">' + n + '</span>' : '') + ph('caret-right') + '</a>'; };
      var tabs = NAV.filter(function (n) { return under.indexOf(n[0]) !== -1; }).sort(function (a, b) { return (b[0] === 'match') - (a[0] === 'match'); });
      var links = [].filter.call(foot.querySelectorAll('.foot-links a'), function (a) { return !a.hidden; });
      host.innerHTML = (tabs.length ? '<div class="card mo-c">' + tabs.map(function (n) { return row(root + n[3], n[2], n[1], n[0], n[0] === 'match' && errCount ? errCount + ' to fix' : ''); }).join('') + '</div>' : '') +
        '<div class="card mo-c">' + links.map(function (a) { var k = a.getAttribute('data-foot') || a.id || 'rules'; return row(a.getAttribute('href'), FOOT_ICON[k] || 'book-open', a.textContent, k); }).join('') + '</div>' +
        '<p class="mo-end">GVC Workspace <span class="beta">Beta</span><br>The GVC Team · Douglas Elliman</p>';
    }
    // the main area stays hidden until we know who is here
    function showMain(on) { if (!main) return; main.hidden = !on; }
    if (pageKey) showMain(false);
    // the footer's Guide, Platforms and Tasks links go only where they lead somewhere: Guide and Platforms where the person may open them, Tasks where the Overview draws it.
    // Track record is drawn only for a person who-sees says can read it (never in the fallback footer, which knows nobody's role)
    function footLinks() {
      var g = foot.querySelector('[data-foot="guide"]'), t = foot.querySelector('[data-foot="tasks"]'), pf = foot.querySelector('[data-foot="platforms"]'), dl = foot.querySelector('[data-foot="deals"]');
      var fallback = !global.GVC_SEES && !!(shell && shell.me);   // who-sees.js not loaded: today's links
      foot.querySelector('.foot-links').hidden = !!(sees && sees.view === 'site');   // a site lead's footer is the team line alone
      g.hidden = !(fallback || (sees && sees.pageAllowed('guide')));
      pf.hidden = !(fallback || (sees && sees.pageAllowed('platforms')));
      dl.hidden = !(sees && sees.can('readTrack') && sees.pageAllowed('deals'));
      t.hidden = !(fallback || (sees && (sees.view === 'owner' || sees.view === 'full' || sees.view === 'ops')));
    }
    function gate() {
      body.classList.add('who-ready');   // whoAmI has been decided one way or another: the page may show (or the refusal stands)
      footLinks();
      if (!main || !pageKey) return;
      if (refuse) { refuse.remove(); refuse = null; }
      if (!sees || sees.view === 'none' || sees.pageAllowed(pageKey)) { showMain(true); return; }
      showMain(false);
      // a site lead (0041) has one page: any other address takes him there, not to a refusal
      if (sees.view === 'site') { global.location.replace(root + 'site/'); return; }
      refuse = doc.createElement('div'); refuse.className = 'wrap ws-refuse'; refuse.setAttribute('role', 'status');
      refuse.innerHTML = '<div class="card empty"><p><b>This page isn\'t part of your workspace.</b></p><p>' + (pageKey === 'add-place' ? 'Matt, admins and the ops managers add properties and pitches. Ask one of them to add yours.' : 'If you need it, ask Matt.') + '</p><p><a class="b" href="' + root + '">Go to the Overview</a></p></div>';
      main.after(refuse);
    }
    var searchBtn = doc.getElementById('wsSearchBtn');
    var syncParts = [];
    function showSyncs(on) {
      syncParts.forEach(function (el) { el.hidden = !on; });
    }
    function applyWho(w) {
      var ok = !!(w && !w.checkFailed && w.role);
      sees = ok && global.GVC_SEES ? global.GVC_SEES.of(w) : null;
      drawnFor = ok && KEEP ? KEEP.keyOf(w.email, w.previewKey) : null;   // whose panel this is, for the next page
      var siteView = !!(sees && sees.view === 'site');
      searchBtn.hidden = siteView || !!(P && !P.signedIn());   // signed out there is nothing to search, and a site lead reads no listing (0041)
      // and no nav (no rail, no tab bar), no Beta pill, no footer links: his page is the whole workspace (body.ws-site, workspace.css);
      // the account button stays (his sign-out; the owner's View as menu and bar when the owner previews him)
      body.classList.toggle('ws-site', siteView);
      top.querySelector('.beta').hidden = siteView;
      var fallback = ok && !global.GVC_SEES;   // a page that hasn't loaded who-sees.js keeps today's whole nav
      errUser(ok ? w : null);
      drawNav(siteView ? [] : sees ? sees.nav : fallback ? allIds : []);
      showSyncs(sees ? sees.syncs : fallback);
      drawFind();
      gate();
    }

    /* the sync rows behind one button (rail and phone) */
    var mini = doc.getElementById('wsSyncMini'), syncBox = doc.getElementById('wsSyncBox');
    var behind = function () { if (global.GVC_SHEET) global.GVC_SHEET.undress(); }, small = function () { return global.innerWidth <= 720; };   // a phone's panel is a sheet: closing it frees the page behind, and focus goes back
    function closeSyncBox() { top.classList.remove('sync-open'); mini.setAttribute('aria-expanded', 'false'); behind(); if (small()) doc.getElementById('wsMe').focus(); }
    mini.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = !top.classList.contains('sync-open');
      top.classList.toggle('sync-open', open); mini.setAttribute('aria-expanded', String(open));
      placeSyncBox();
    });
    // on the rail the box's top lines up with the Sync button, kept inside the window
    function placeSyncBox() {
      syncBox.style.top = '';
      if (!top.classList.contains('sync-open') || global.innerWidth <= 720) return;
      var r = mini.getBoundingClientRect(), h = syncBox.offsetHeight;
      syncBox.style.top = Math.max(8, Math.min(r.top, global.innerHeight - h - 8)) + 'px';
    }
    global.addEventListener('resize', placeSyncBox);
    doc.addEventListener('click', function (e) { if (top.classList.contains('sync-open') && !syncBox.contains(e.target)) closeSyncBox(); });
    doc.addEventListener('keydown', function (e) { if (e.key === 'Escape' && top.classList.contains('sync-open')) { closeSyncBox(); if (!small()) mini.focus(); } });
    // the worst of the rows on show, on the button's dot and icon
    function paintMini() {
      var rows = ['wsFootSync', 'wsFootAsana', 'wsDrive'].map(function (id) { return doc.getElementById(id); })
        .filter(function (el) { return el && !el.hidden && el.textContent; });
      var bad = rows.some(function (el) { return el.classList.contains('warn'); });
      // a browser that never connected Drive is not a sync that failed: its row offers Connect Drive, and this stays as the syncs are
      var unknown = !bad && rows.some(function (el) { return el.id !== 'wsDrive' && el.classList.contains('off'); });
      var st = bad ? 'bad' : unknown ? 'off' : 'ok';
      mini.querySelector('.dot').className = 'dot ' + st;
      mini.querySelector('.ph').className = 'ph ' + (st === 'bad' ? 'ph-cloud-warning' : st === 'off' ? 'ph-cloud' : 'ph-cloud-check');
      var words = st === 'bad' ? 'Sync needs a look' : st === 'off' ? 'Sync' : 'Synced';
      mini.querySelector('.sync-mini-l').textContent = words; mini.title = words;
    }

    /* the Errors count beside the nav item: the Errors page sets it, other pages show the last one seen */
    var ERR_KEY = 'gvc.ws.errors', errCount = 0, errKey = null, errSet = false;
    function paintErrors(n) {
      var a = navEl.querySelector('a[data-nav="match"]'), more = navEl.querySelector('a[data-nav="more"]');
      if (!a) return;
      [[a, 'Errors, ' + n + ' to fix'], [more, 'More, ' + n + ' errors to fix']].forEach(function (x) {
        if (!x[0]) return;
        if (n > 0) { x[0].setAttribute('data-count', n > 99 ? '99+' : String(n)); x[0].setAttribute('aria-label', x[1]); }
        else { x[0].removeAttribute('data-count'); x[0].removeAttribute('aria-label'); }
      });
    }
    // the count is kept for the person signed in, so one person's count never shows for the next
    function errUser(w) {
      errKey = w && !w.preview ? ERR_KEY + '.' + String(w.email || w.name || '').toLowerCase() : null;   // a previewed person's count is never kept as the owner's
      try {
        if (!errKey) { if (!errSet) errCount = 0; }
        else if (errSet) global.localStorage.setItem(errKey, String(errCount));
        else errCount = +global.localStorage.getItem(errKey) || 0;
      } catch (e) { /* no storage */ }
    }

    /* Ctrl K (or Cmd K) opens the search from anywhere */
    doc.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key && e.key.toLowerCase() === 'k') {
        if (doc.querySelector('.walk') || doc.getElementById('wsSearchBtn').hidden) return;
        e.preventDefault();
        if (!doc.getElementById('wsSearchPop')) doc.getElementById('wsSearchBtn').click();
        else doc.getElementById('wsSearchGlobal').focus();
      }
    });

    /* a phone's top bar: Back goes where the person came from when that was one of our pages, else where the link says; the page's
       title is in the bar once the big one has scrolled away */
    var backEl = doc.getElementById('wsBack'), titleEl = doc.getElementById('wsTitle');
    backEl.addEventListener('click', function (e) {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return;
      var from = null; try { from = new URL(doc.referrer); } catch (x) { /* opened by itself */ }
      if (global.history.length > 1 && from && from.origin === global.location.origin && /\/workspace\//.test(from.pathname) && from.pathname + from.search !== global.location.pathname + global.location.search) { e.preventDefault(); global.history.back(); }
    });
    var ticking = false;
    function paintTitle() {
      ticking = false;
      var h = main && main.querySelector('h1'), r = h && h.getClientRects().length ? h.getBoundingClientRect() : null, away = r ? r.bottom < 52 : global.scrollY > 8;
      top.classList.toggle('scrolled', away);
      top.classList.toggle('under', away || (doc.body.classList.contains('over') ? !!r && r.top < 48 : global.scrollY > 4));   // the words sliding behind the bar never show through Back (a photo may)
      var t = away && r ? (h.querySelector('[data-name]') || h).textContent.trim() : ''; if (t && titleEl.textContent !== t) titleEl.textContent = t;
    }
    global.addEventListener('scroll', function () { if (!ticking && global.innerWidth <= 720) { ticking = true; global.requestAnimationFrame(paintTitle); } }, { passive: true });

    /* a list a person opened a home from ([data-turn]) is kept for this tab, so a phone's page for it can go to the one before and after */
    doc.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('[data-turn] a[href*="job/?"]'); if (!a) return;
      // (a lot's houses, beside their row, are not stops of their own)
      var seen = {}, xs = [].map.call(a.closest('[data-turn]').querySelectorAll('a[href*="job/?"]:not(.nd-lot a)'), function (x) { return [new URL(x.href).search, (x.querySelector('b') || x).textContent.trim()]; })
        .filter(function (x) { return !seen[x[0]] && (seen[x[0]] = 1); });
      try { global.sessionStorage.setItem('gvc.turn', JSON.stringify(xs)); } catch (x) { /* private window: no turning */ }
    }, true);

    var shell = { readOnly: true };
    /* the Elliman rentals of homes for sale (GVC_WS.alsoRent), read only when `jobs`, what this person sees, holds a sale it could apply to.
       → whether the words on any of them changed, so the page redraws only then. A failed read keeps what was there, and is no error */
    shell.readRentals = function (jobs) {
      var W = global.GVC_WS;
      if (!jobs.some(W.mayAlsoRent)) return Promise.resolve(false);
      return P.call(W.alsoRentPath()).then(function (rows) {
        var was = shell.rentals; shell.rentals = rows || [];
        return jobs.some(function (j) { return W.alsoRentWord(j, was) !== W.alsoRentWord(j, shell.rentals); });
      }).catch(function () { return false; });
    };
    shell.setErrors = function (n) {
      n = Math.max(0, parseInt(n, 10) || 0);
      errCount = n; errSet = true;
      try { if (errKey) global.localStorage.setItem(errKey, String(n)); } catch (e) { /* no storage */ }
      paintErrors(n);
    };
    // the team's plain words on everything this page shows, now and as it redraws (words.js)
    if (global.GVC_WORDS) global.GVC_WORDS.tidy(body);

    /* ---------- Drive ---------- */
    var pill = doc.getElementById('wsDrive');
    var driveNow = null;
    function paintDrive(s) {
      driveNow = s;
      var l = DRIVE_LABEL[s] || DRIVE_LABEL.error;
      pill.textContent = l[0]; pill.className = 'pill-ok' + (l[1] ? ' ' + l[1] : '');
      paintMini();
      shell.readOnly = s !== 'connected';
      // the side panel is the same on every page; only a page that needs Drive gets the banner
      if (opts.noDrive) { if (opts.onDrive) opts.onDrive(s); return; }
      banner.innerHTML = '';
      // the banner is only for a computer that had Drive and lost it: one button, no second
      // "Connect Drive" beside the header's (overhaul 2). Everyone else sees the header pill only.
      banner.hidden = s !== 'needs-click';
      if (s === 'needs-click') {
        var t = doc.createElement('span');
        t.textContent = 'Drive needs one click to reconnect on this computer.';
        var ic = doc.createElement('i'); ic.className = 'ph ph-cloud-slash'; ic.setAttribute('aria-hidden', 'true');
        t.className = 'grow';
        banner.appendChild(ic);
        var b = doc.createElement('button'); b.type = 'button'; b.className = 'b sm primary';
        b.textContent = 'Reconnect Drive';
        b.addEventListener('click', driveClick);
        banner.append(t, b);
      }
      if (opts.onDrive) opts.onDrive(s);
    }
    function refreshDrive() { return (D ? D.state() : Promise.resolve('error')).then(function (s) { paintDrive(s); return s; }); }
    function driveClick() {
      if (!D) return;
      D.state().then(function (s) {
        if (s === 'needs-click') return D.reconnect();
        if (s === 'not-connected' || s === 'error') return D.connect();
      }).catch(function () { /* sign-in not started */ }).then(refreshDrive);
    }
    pill.addEventListener('click', driveClick);
    shell.driveClick = driveClick;   // a page's own "Connect Drive" is this same sign-in
    // pages that never need Drive (Errors, Tools): no read-only banner
    if (opts.noDrive) banner.style.display = 'none';
    shell.driveState = refreshDrive;
    refreshDrive();

    /* ---------- sync now ---------- */
    var syncBtn = doc.getElementById('wsSync'), syncText = 'DE sync status loading', unpaired = false;
    // sync rows, Sync now and the sync button are Matt's alone: they stay in the page, hidden, so what reads them keeps working
    syncParts = [mini, syncBox, syncBtn].concat([].slice.call(syncBox.querySelectorAll('.sync-row')));
    // the helper only runs on a desktop PC; a phone or Safari (no folder API) doesn't even ask, so no
    // "local network" prompt there
    function checkHelper() {
      return (typeof global.showDirectoryPicker === 'function' ? helper('GET', '/health') : Promise.reject(new Error('no helper here'))).then(function (h) {
        syncBtn.disabled = false;
        doc.getElementById('wsSyncL').textContent = 'Sync now';
        unpaired = !h.paired;
        syncBtn.title = unpaired ? 'Pair this browser with the helper: click, then type the code that node helper/pair.js prints on this PC.'
          : 'Sync now: Asana, then DE. ' + syncText;
      }, function () {
        // the helper runs on Matt's PC only: elsewhere the pills still say when each last synced
        syncBtn.disabled = true;
        syncBtn.title = 'Sync now works only on the PC that runs the helper.';
        // the reason on the button itself, not only on hover (words.js says it plainly)
        doc.getElementById('wsSyncL').textContent = 'Sync runs on the PC that runs the helper';
        if (global.GVC_WORDS) global.GVC_WORDS.tidy(syncBtn);
      });
    }
    // only the owner has the Sync button, so only the owner's page asks the PC's own app: anyone else's browser would
    // show its "access other apps and services on this device" prompt for a button they never see (Jonathan, 2026-12-17)
    if (P && P.signedIn()) P.whoAmI().then(function (w) { return !!(w && !w.checkFailed && global.GVC_SEES && global.GVC_SEES.of(w).syncs); }, function () { return false; })
      .then(function (yes) { if (yes) checkHelper(); });
    syncBtn.addEventListener('click', function () {
      if (unpaired) {   // pairing lives here since the Slice 0 lab page went (D115)
        var code = global.prompt('Pairing code (run node helper/pair.js on this PC to see it):');
        if (!code) return;
        try { global.localStorage.setItem(PAIR_KEY, code.trim()); } catch (e) { /* this browser keeps nothing */ }
        checkHelper().then(function () { if (unpaired) global.alert('That code didn\'t pair. Check it and try again.'); });
        return;
      }
      if (!global.confirm('This takes approx. 5 minutes, are you sure?')) return;
      syncBtn.disabled = true;
      syncBtn.title = 'Syncing Asana, then DE…';
      helper('POST', '/sync').then(function (r) {
        syncBtn.title = shell.lastSync = syncWords(r);
        shell.refreshSync();   // the pills say the new run
        if (opts.onSynced) opts.onSynced(r);
      }, function (e) { syncBtn.title = e.message; }).then(function () { syncBtn.disabled = false; });
    });
    shell.setSync = function (h) {
      syncText = h.text;
      if (!syncBtn.disabled && !shell.lastSync) syncBtn.title = 'Sync now: Asana, then DE. ' + h.text;   // a sync's result stays readable
      paintSync(doc.getElementById('wsFootSync'), 'DE', h);
    };
    shell.setAsana = function (h) { paintSync(doc.getElementById('wsFootAsana'), 'Asana', h); };
    /* a short label in the pill, the whole line (when it last ran, or why not) on hover */
    var SYNC_LABEL = { ok: [' synced', ''], amber: [' sync late', 'warn'], red: [' sync failed', 'warn'], never: [' not synced', 'off'] };
    function paintSync(el, src, h) {
      el.hidden = !h.text;
      var l = SYNC_LABEL[h.state] || SYNC_LABEL.never;
      el.textContent = h.synced ? h.text : src + l[0];   // "Synced 4 min ago", or today's short label
      el.className = 'pill-ok' + (l[1] ? ' ' + l[1] : '');
      el.title = h.text + (h.why ? '. ' + h.why : '');
      // a late or failed sync says why in the row itself, not only on hover (the Overview's sync cards went in stage 11b)
      var why = el.parentNode.querySelector('.sync-why');
      if (h.why && l[1] === 'warn') {
        if (!why) { why = doc.createElement('span'); why.className = 'sync-why'; el.parentNode.appendChild(why); }
        why.textContent = h.why; if (global.GVC_WORDS) global.GVC_WORDS.tidy(why);
      } else if (why) why.parentNode.removeChild(why);
      paintMini();
    }

    /* ---------- search: its own dropdown on every page (Matt, 10-28) ---------- */
    var searchRows = null;
    /* Buildings (R2, 2d): for the views that have the building page, up to 3 of the 8 results are buildings (by label), listed first when the words are a building's own address.
       Their read is caught on its own, so a failure there leaves the job search working; it is made once per page load, capped at 500. */
    var BUILDINGS_MAX = 3, RESULTS_MAX = 8;
    function loadSearchRows() {
      if (searchRows) return searchRows;
      if (!P || !P.signedIn()) return Promise.resolve([]);
      // a read that fails rejects (it is not an empty list), so the failure is never cached: the next search asks again
      var failed = function () { var none = []; none.failed = true; return none; };
      var ask = function (path) { return P.call('/rest/v1' + path).then(function (r) { return r || []; }); };
      var whoP = P.whoAmI();
      // the buildings read starts beside the job reads once we know who this is; it never fails the search, and a slow or retrying one is given up on after 3 s
      var bldP = whoP.then(function (w) {
        var S0 = global.GVC_SEES && w && !w.checkFailed && w.role ? global.GVC_SEES.of(w) : null;
        if (!S0 || !S0.pageAllowed('building')) return { rows: [], withB: false };
        // given up on after 3 s for THIS search, but the read is not thrown away: a late answer fills the cache below (so the next search finds buildings)
        var read = ask('/buildings?select=id,label,key&order=label.asc&limit=500').then(null, function () { return []; });
        var gaveUp = new Promise(function (res) { setTimeout(function () { res(null); }, 3000); });
        return Promise.race([read, gaveUp]).then(function (rows) { return rows ? { rows: rows, withB: true } : { rows: [], withB: true, late: read }; });
      }, function () { return { rows: [], withB: false }; });
      searchRows = Promise.all([
        whoP,
        ask('/properties?select=id,slug,label,kind,market,stage,core,dev_project_id,side,milestones,asana_gid,de,place_id,stage_source,asana_section:asana->>section,sale_rent:asana->fields->>Sale/Rent,gone:asana->>gone,off_why:asana->>offWhy,status_since:asana->>statusSince&stage=not.is.null').then(function (rows) {
          // the few homes for sale or rent under a development: whether Elliman still shows each (M44). Without it they are found as before
          if (!rows.some(function (x) { return x.dev_project_id && x.stage === 'Live'; })) return rows;
          return ask('/properties?select=id,match&dev_project_id=not.is.null&stage=eq.Live&limit=300').then(function (ms) {
            var by = {}; ms.forEach(function (m) { by[m.id] = m.match; }); rows.forEach(function (x) { if (by[x.id]) x.match = by[x.id]; }); return rows;
          }, function () { return rows; });
        }),
        ask('/pitches?select=id,slug,label,market,outcome,won_property_id,core,pitched_on'),
        ask('/dev_projects?select=id,slug,label,market,status,archived_at,house_listing_id,milestones,size_band,facts,units:overview->units'),   // facts: its kind and town; the units (not the open work) for the phase
        bldP,
        // an address found however it is typed (seek.js); without the two scripts the words as typed still work
        script('address-aliases.js', 'GVC_ADDR').then(function () { return script('seek.js', 'GVC_SEEK'); }).then(null, function () { return null; })
      ]).then(function (r) {
        var W = global.GVC_WS, who = r[0];
        r[3].forEach(function (d) { d.overview = { units: d.units || null }; delete d.units; });   // the board's phase needs overview.units
        if (!W || !who || who.checkFailed || !who.role) { searchRows = null; return failed(); }
        var S = global.GVC_SEES ? global.GVC_SEES.of(who) : null;
        var raw = {}; r[1].forEach(function (x) { raw[x.id] = x; });
        // every row goes through buildJobs, then only what this person may list is offered (a sold unit or another state's listing never is)
        var jobs = W.buildJobs({ properties: r[1], pitches: r[2], devProjects: r[3] }, W.today(new Date()), { archived: true })
          .filter(function (j) { return !S || S.inList(j); });
        // a development whose page is one of its listings now, one this person may list, comes up once: as that listing (D169)
        var offered = {}; jobs.forEach(function (j) { offered[j.id] = true; });
        var pageOf = {}; r[3].forEach(function (d) { pageOf[d.id] = d.house_listing_id; });
        var found = jobs.filter(function (j) { return !(j.homesListed && offered[pageOf[j.id]]) && !(j.homesOver && !j.homeRows.some(function (ids) { return ids.some(function (id) { return offered[id]; }); })); });   // every home sold, and none this person may list: nothing left to find
        var withB = r[4].withB, bs = r[4].rows;
        var out = found.map(function (j) {
          var p = raw[j.house ? j.house.id : j.id], c = (p && p.core) || {}, stage = j.goneSince && j.stage === 'Live' ? 'Not on Elliman' : j.stage;   // a unit Elliman has stopped showing is not said to be Active
          var o = { href: j.href, market: j.market, town: j.type === 'development' ? (j.facts && j.facts.town) || '' : c.town || c.city || '' };
          if (j.type === 'development') { o.name = j.name || 'Development'; o.meta = [j.market, 'Development', j.archived ? 'Archived' : j.status === 'dormant' ? 'Paused' : j.status === 'finished' ? 'Finished' : j.stage]; o.hay = [j.name, j.market, 'development', j.place, c.address, c.city, c.town].concat((j.homes || []).map(function (h) { return h.name; })).join(' '); }
          else if (j.type === 'pitch') { o.name = j.name || 'Pitch'; o.meta = [j.market, 'Pitch']; o.hay = [j.name, j.market, 'pitch'].join(' '); }
          else { o.name = j.name || c.address || 'Untitled listing'; o.meta = [j.market, j.type === 'rental' ? 'Rental' : '', stage]; o.hay = [(p && p.label) || j.name, c.address, c.unit, c.city, c.town, j.market, stage].concat(small() && global.GVC_AGENT ? (c.agentIds || []).map(function (id) { return (global.GVC_AGENT(id) || {}).name; }) : []).join(' '); }   // on a phone it stands in for Resell's own search, which finds a home by its agent
          // what it goes by: the name it is drawn with and its own address. The rest of `hay` (town, state, a lot's houses) is found but ranks below
          o.names = (j.type === 'development' || j.type === 'pitch' ? j.name || '' : [o.name, p && p.label, c.address, c.unit].join(' ')).toLowerCase();
          o.hay = o.hay.toLowerCase();
          o.job = j;
          return o;
        });
        // a home still under its development, with a page of its own
        found.forEach(function (j) { (j.homes || []).forEach(function (h) {
          if (!h.gone && (!j.house || j.house.id !== h.id)) out.push({ href: h.href, market: h.market, town: (j.facts && j.facts.town) || '', name: h.name, meta: [h.market, 'Part of ' + j.name], names: h.name.toLowerCase(), hay: [h.name, h.market].join(' ').toLowerCase() });
        }); });
        // two places with one number and street name say which town each is in
        var byStreet = {}; out.forEach(function (x) { var k = x.town && /^\d/.test(x.name) && x.name.toLowerCase().split(/\s+/).slice(0, 2).join(' '); if (k) (byStreet[k] = byStreet[k] || []).push(x); });
        Object.keys(byStreet).forEach(function (k) { var l = byStreet[k]; if (l.some(function (x) { return x.town.toLowerCase() !== l[0].town.toLowerCase(); })) l.forEach(function (x) { x.meta = [x.town].concat(x.meta); }); });
        var asRows = function (list) { return list.filter(function (b) { return b && b.id; }).map(function (b) { var nm = b.label || b.key || 'Building'; return { building: true, href: 'building/?id=' + encodeURIComponent(b.id), name: nm, meta: ['Building'], hay: nm.toLowerCase() }; }); };
        out = asRows(bs).concat(out); out.withBuildings = withB;
        // what is coming to market near a place (nearby.js): the states this person's New Dev board shows, and the developments they were just offered
        out.states = comingStates(S);
        out.devs = W.onceEach(jobs, jobs).filter(function (j) { return j.type === 'development' && W.isLiveDev(j); }).map(function (j) { return { id: j.id, name: j.name, href: j.href, town: (j.facts && j.facts.town) || '' }; });
        // a buildings read that was given up on after 3 s fills the cached list when it lands: it is never cached as empty for the whole page load
        if (r[4].late) { var list = out; r[4].late.then(function (late) { var add = asRows(late || []); if (add.length) Array.prototype.unshift.apply(list, add); }); }
        return out;
      }).then(null, function () { searchRows = null; return failed(); });
      return searchRows;
    }
    /* Coming to market nearby (nearby.js): the pipeline lines for the states a person's New Dev board shows them. Nobody else's page asks for them.
       The two scripts and the one read are fetched the first time such a person searches; a failure is never kept, so the next search asks again. */
    function comingStates(S) {
      var MK = global.GVC_MARKETS;
      if (!S || !MK || !MK.comingUp || !S.pageAllowed('newdev')) return [];
      return MK.CODES.filter(function (c) { return MK.comingUp(c) && (!S.devStates || S.devStates.indexOf(c) !== -1); });
    }
    function script(file, name) {
      if (global[name]) return Promise.resolve();
      return new Promise(function (res, rej) {
        var el = doc.createElement('script');
        el.src = root + '../assets/js/' + file;
        el.onload = function () { if (global[name]) res(); else rej(new Error(file)); };
        el.onerror = function () { el.remove(); rej(new Error(file)); };
        doc.head.appendChild(el);
      });
    }
    var comingP = null;
    function loadComing(rows) {
      if (!comingP) {
        comingP = Promise.all([
          P.call('/rest/v1/dev_pipeline?select=asana_gid,name,section,town,state,units,window_start,window_end,est_listing,touched_at,read_at,dev_project_id,gone_at&gone_at=is.null&order=asana_gid&limit=300'),
          script('dev-pipeline.js', 'GVC_PIPELINE'), script('nearby.js', 'GVC_NEARBY')
        ]).then(function (r) {
          var PL = global.GVC_PIPELINE, lines = r[0] || [], stall = PL.stalled(lines, new Date());
          return { list: global.GVC_NEARBY.entries(lines, rows.devs, { PL: PL, states: rows.states }), note: stall ? 'The pipeline list hasn\'t been read since ' + stall.since + '.' : '' };
        });
        comingP.then(null, function () { comingP = null; });
      }
      return comingP;
    }

    function closeSearch(refocus) {
      var old = doc.getElementById('wsSearchPop'); if (!old) return;
      old.remove(); behind(); doc.removeEventListener('click', onSearchOutside, true); doc.removeEventListener('keydown', onSearchKey);
      if (refocus) doc.getElementById('wsSearchBtn').focus();
    }
    function onSearchOutside(e) { var m = doc.getElementById('wsSearchPop'); if (m && !m.contains(e.target) && !doc.getElementById('wsSearchBtn').contains(e.target)) closeSearch(small()); }
    function onSearchKey(e) { if (e.key === 'Escape') closeSearch(true); }
    /* The search itself: an input and its results drawn into host. The header's pop-up and the phone's box on the Overview are both this.
         o = { q, res     the ids of the input and of the results
               page       true for the box that is part of the page: nothing is drawn under it until someone types, no row is marked until an
                          arrow key, Enter puts the keyboard away and Escape empties it } */
    /* the search says "Also for rent" only where the page has already read the rentals (readRentals): it reads nothing for it */
    function alsoRentWord(x) { return x.job && shell.rentals ? global.GVC_WS.alsoRentWord(x.job, shell.rentals) : ''; }
    function searchBox(host, o) {
      var withB = !!(sees && sees.pageAllowed('building'));   // the views that have the building page also search buildings
      var wordsOf = function () {
        var t = withB ? { ph: 'Search an address, building or town', aria: 'Search an address, building or town', none: 'Nothing matches that. Try just the street or the town.', type: 'Type an address, unit, building or town.' } : { ph: 'Search an address or town', aria: 'Search an address or town', none: 'Nothing matches that. Try just the street or the town.', type: 'Type an address, unit or town.' };
        if (o.page) t.ph = withB ? 'Address, building or town' : 'Address or town';
        return t;
      };
      host.innerHTML = (o.page ? '<label class="find-l">' + ph('magnifying-glass') : '') + '<input type="search" id="' + o.q + '" placeholder="' + wordsOf().ph + '" autocomplete="off" aria-label="' + wordsOf().aria + '"' + (o.page ? ' enterkeyhint="search"' : '') + '>' + (o.page ? '</label>' : '') +
        '<div class="sres" id="' + o.res + '" role="listbox" aria-label="Results"></div>';
      var input = doc.getElementById(o.q), res = doc.getElementById(o.res), first = o.page ? -1 : 0;
      // jobs: what the search found; near: { title, rows } from nearby.js; note: one line under the results; waiting: the nearby part is on its way
      var jobs = [], near = null, note = '', shown = [], active = first, failedRead = false, waiting = false, asked = 0;
      function paint() {
        var W2 = wordsOf(), typed = !!input.value.trim();
        shown = jobs.concat(near ? near.rows : []);
        if (waiting) res.setAttribute('aria-busy', 'true'); else res.removeAttribute('aria-busy');
        var rows = shown.map(function (x, i) {
          var head = x.building && (i === 0 || !shown[i - 1].building) ? 'Buildings' : near && i === jobs.length ? near.title : '';
          return (head ? '<div class="sgroup" role="presentation">' + esc(head) + '</div>' : '') + '<a role="option" href="' + esc(root + x.href) + '"' + (i === active ? ' aria-selected="true"' : '') + '><b>' + esc(x.name) + '</b><small>' + esc(x.meta.concat(alsoRentWord(x)).filter(Boolean).join(' · ')) + '</small></a>';
        }).join('');
        if (!rows) {
          if (o.page && !typed) { res.innerHTML = ''; return; }
          if (typed && waiting) { busy(); return; }
          rows = '<p role="status">' + (failedRead ? 'The search couldn\'t load. Try again.' : typed ? W2.none : W2.type) + '</p>';
        }
        res.innerHTML = rows + (note ? '<p class="snote" role="status">' + esc(note) + '</p>' : '');
      }
      function busy() { if (global.GVC_SKEL) global.GVC_SKEL.show(res, 'line', 3); else res.innerHTML = ''; }
      function run() {
        var q = input.value, words = q.toLowerCase().split(/\s+/).filter(Boolean), n = ++asked;   // an answer to an older question never overwrites a newer one
        if (!words.length) { jobs = []; near = null; note = ''; waiting = false; active = first; paint(); return; }
        res.setAttribute('aria-busy', 'true');
        if (o.page && !shown.length) busy();
        loadSearchRows().then(function (rows) {
          if (n !== asked) return;
          failedRead = !!rows.failed;
          if (rows.withBuildings && !withB) { withB = true; input.placeholder = wordsOf().ph; input.setAttribute('aria-label', wordsOf().aria); }
          var fits = function (hay) { return global.GVC_SEEK ? global.GVC_SEEK.match(q, hay) : words.every(function (w) { return hay.indexOf(w) !== -1; }); };
          var hit = rows.filter(function (x) { return fits(x.hay); });
          var bh = hit.filter(function (x) { return x.building; }).slice(0, BUILDINGS_MAX), rest = hit.filter(function (x) { return !x.building; });
          var named = function (x) { return fits(x.names); };
          // open before closed or archived, then what goes by these words before what only sits near them; each part in the order it was in
          var over = function (x) { return x.job && (x.job.closed || x.job.archived || x.job.archivedWhy) ? 1 : 0; };
          rest = rest.map(function (x, i) { return [over(x) * 2 + (named(x) ? 0 : 1), i, x]; }).sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }).map(function (x) { return x[2]; });
          // up to 3 of the 8 are buildings: first when the words are how the building's own address starts ("15 e 69"), else after the jobs
          var own = bh.length && bh.some(function (x) { var w = x.hay.split(/\s+/); return words.every(function (q, i) { return (w[i] || '').indexOf(q) === 0; }); });
          var js = rest.slice(0, RESULTS_MAX - bh.length);
          jobs = own ? bh.concat(js) : js.concat(bh);
          near = null; note = ''; active = first;
          waiting = !failedRead && !!(rows.states && rows.states.length) && words.join('').length >= 3;
          if (waiting) loadComing(rows).then(function (c) {
            if (n !== asked) return;
            waiting = false; note = c.note;
            near = global.GVC_NEARBY.find(q, c.list, rest, { states: rows.states, have: jobs.map(function (x) { return x.href; }) });
            paint();
          }, function () {
            if (n !== asked) return;
            waiting = false; note = 'Couldn\'t check what\'s coming to market.'; paint();
          });
          paint();
        });
      }
      input.addEventListener('input', run);
      input.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          if (shown.length) { active = active < 0 ? (e.key === 'ArrowDown' ? 0 : shown.length - 1) : (active + (e.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length; paint(); res.querySelector('[aria-selected]').scrollIntoView({ block: 'nearest' }); }
        } else if (e.key === 'Enter') {
          if (shown[active]) global.location.href = root + shown[active].href; else if (o.page) input.blur();
        } else if (e.key === 'Escape' && o.page) { input.value = ''; run(); }
      });
      paint();
      return input;
    }
    doc.getElementById('wsSearchBtn').addEventListener('click', function () {
      if (doc.getElementById('wsSearchPop')) { closeSearch(false); return; }
      closeMenu(false);
      // the page already has the search box on show (an agent's phone): go to it, never a second one
      var own = doc.getElementById('wsFindQ');
      if (own && own.getClientRects().length) { global.scrollTo(0, 0); own.focus(); return; }
      var pop = doc.createElement('div'); pop.className = 'sbox'; pop.id = 'wsSearchPop';
      top.appendChild(pop);
      var typeIn = searchBox(pop, { q: 'wsSearchGlobal', res: 'wsSearchRes' });
      if (global.GVC_SHEET) global.GVC_SHEET.dress(pop, function () { closeSearch(true); }, 'Search');
      typeIn.focus(); loadSearchRows();
      doc.addEventListener('keydown', onSearchKey); doc.addEventListener('click', onSearchOutside, true);
    });

    /* An agent's phone opens on the search ("Answer the buyer"): the box is the first thing on the Overview, above their listings.
       It is drawn for an agent's view at every width and shown at 720px and under (.find, workspace.css), where the job list's own
       filter steps aside (body.ws-find). It never takes the focus by itself: that would open the keyboard over their listings. */
    function drawFind() {
      var on = !!(main && pageKey === 'overview' && sees && sees.view === 'agent'), box = doc.getElementById('wsFind');
      body.classList.toggle('ws-find', on);
      if (!on || box) { if (box && !on) box.remove(); return; }
      box = doc.createElement('section'); box.className = 'find'; box.id = 'wsFind'; box.setAttribute('aria-label', 'Search');
      var head = main.querySelector(':scope > .page-h'), bar = doc.getElementById('viewAsBar');
      main.insertBefore(box, head || (bar ? bar.nextSibling : main.firstChild));
      searchBox(box, { q: 'wsFindQ', res: 'wsFindRes', page: true });
    }

    /* coming back to a page (Back button, a restored tab): the browser may hand over the old, frozen copy, so
       re-read it. Only when it really was restored from history, never on a normal load. */
    global.addEventListener('pageshow', function (e) { if (e.persisted) { drawnFor = undefined; global.location.reload(); } });   // its panel is as old as it is: not kept
    /* ...and put it back where the person was: what is on the page is drawn after the browser has tried. Once the real rows are drawn and the page is tall enough again, or 8
       seconds, or the person scrolls, types or taps first. Kept for this tab only, one place for each address */
    (function () {
      var KEY = 'gvc.at', here = global.location.pathname + global.location.search, at = null, was = global.performance && global.performance.getEntriesByType ? (global.performance.getEntriesByType('navigation')[0] || {}).type : '';
      function all() { try { return JSON.parse(global.sessionStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
      global.addEventListener('pagehide', function () { try { var a = all(); a[here] = Math.round(at === null ? global.scrollY : at); global.sessionStorage.setItem(KEY, JSON.stringify(a)); } catch (e) { /* nothing kept: the top, as before */ } });
      if ((was !== 'back_forward' && was !== 'reload') || global.location.hash) return;
      if (global.history.state && global.history.state.track) return;   // the track record puts itself back: its list may have been narrowed by a search it doesn't keep (deals-page.js)
      at = +all()[here] || null;
      if (at === null) return;
      var end = Date.now() + 8000, held = 0, stops = ['wheel', 'touchstart', 'keydown', 'mousedown'];
      function stop() { at = null; clearInterval(timer); stops.forEach(function (n) { global.removeEventListener(n, stop, true); }); }
      var timer = setInterval(function () {
        if (!doc.querySelector('main .skel, main [aria-busy="true"]') && doc.documentElement.scrollHeight - global.innerHeight >= at - 2) { if (Math.abs(global.scrollY - at) > 1) { global.scrollTo({ top: at, behavior: 'instant' }); held = 0; } else if (++held >= 10) stop(); }
        if (Date.now() > end) stop();   // held for a second: a line drawn late above it, or the fonts, would move it
      }, 100);
      stops.forEach(function (n) { global.addEventListener(n, stop, true); });
    })();

    /* ---------- who is signed in ---------- */
    var me = doc.getElementById('wsMe');
    /* nothing decided within 20 s (or a throw before the gate): show the page, as when nobody is signed in */
    function failOpen() { body.classList.add('who-ready'); showMain(true); }
    if (pageKey) setTimeout(function () { if (!body.classList.contains('who-ready')) failOpen(); }, 20000);   // longer than the slowest real answer (an 8 s refresh, then the members read's retries)
    function paintMe() {
      var av = doc.getElementById('wsMeAv');
      var nobody = function (mark, title) { av.textContent = mark; me.title = title; me.setAttribute('data-name', title); me.removeAttribute('data-role'); me.removeAttribute('aria-label'); shell.me = null; };   // no name stays from a kept panel
      if (!P || !P.signedIn()) { nobody('', 'Sign in'); av.innerHTML = ph('user'); me.setAttribute('aria-label', 'Sign in'); applyWho(null); return; }
      P.whoAmI().then(function (w) {
        try {
        av.textContent = w.initials; var real = P.realName ? P.realName(w) : w.name; me.title = 'Signed in as ' + real + (w.preview ? ', viewing as ' + w.name : ''); me.setAttribute('aria-label', 'Account: ' + real + (w.preview ? ', viewing as ' + w.name : '')); shell.me = w;
        // the name and role beside the initials (drawn by CSS, so the button's text stays the initials)
        // a person with a home of their own has had their redirect once they open any page but the Overview: the Overview then stays the Overview
        try {
          var rp = (global.GVC_ROSTER || []).filter(function (r) { return r.name === w.name; })[0];
          if (nav !== 'overview' && rp && homeOf(rp.id)) global.sessionStorage.setItem('gvc.home.done', '1');
        } catch (e) { /* no session storage or roster: nothing to record */ }
        me.setAttribute('data-name', w.name || ''); me.setAttribute('data-role', w.role ? w.role.charAt(0).toUpperCase() + w.role.slice(1) : '');
        viewBar(w);
        applyWho(w);
        } catch (e) { try { applyWho(null); } catch (e2) { failOpen(); } }   // anything thrown on the way: the page's own card, never a page hidden for ever
      }, function () { nobody('?', P.signedIn() ? 'Couldn\'t check' : 'Not signed in'); applyWho(null); });
    }
    me.setAttribute('aria-haspopup', 'true'); me.setAttribute('aria-expanded', 'false');
    function closeMenu(refocus) {
      var old = doc.getElementById('wsMenu'); if (!old) return;
      old.remove(); behind(); me.setAttribute('aria-expanded', 'false');
      doc.removeEventListener('keydown', onKey); doc.removeEventListener('click', onOutside, true);
      if (refocus) me.focus();
    }
    function onKey(e) { if (e.key === 'Escape') closeMenu(true); }
    function onOutside(e) { var m = doc.getElementById('wsMenu'); if (m && !m.contains(e.target) && !me.contains(e.target)) closeMenu(small()); }
    me.addEventListener('click', function () {
      if (doc.getElementById('wsMenu')) { closeMenu(false); return; }
      var m = doc.createElement('div'); m.className = 'menu'; m.id = 'wsMenu';
      var p = doc.createElement('p'); p.textContent = shell.me ? 'Signed in as ' + (P.realName ? P.realName(shell.me) : shell.me.name) : 'Not signed in';
      var b = doc.createElement('button'); b.type = 'button'; b.textContent = P && P.signedIn() ? 'Sign out' : 'Sign in';
      b.addEventListener('click', function () {
        // a tap next to the name mustn't sign anyone out by accident (testers, 10-29)
        if (P.signedIn()) { if (global.confirm('Sign out of the workspace on this device?')) { viewAs(''); b.disabled = true; b.textContent = 'Signing out…'; P.leave(); } }
        else P.askSignIn('Sign in to open the workspace.').then(function (ok) { if (ok) global.location.reload(); });
      });
      m.appendChild(p);
      // the first-day tour, again (overhaul 8): only on a page that has one
      var walkPage = doc.body.getAttribute('data-walk');
      if (walkPage && global.GVC_WALK && global.GVC_WALK.has(walkPage)) {
        var t = doc.createElement('button'); t.type = 'button'; t.textContent = 'Show me around';
        t.addEventListener('click', function () { closeMenu(false); global.GVC_WALK.start(walkPage, shell.me); });
        m.appendChild(t);
      }
      // everyone but Matt connects Drive here: their side panel has no sync rows (call 4)
      if (sees && sees.view !== 'none' && sees.view !== 'site' && !sees.syncs) {
        var dv = doc.createElement('button'); dv.type = 'button'; dv.id = 'wsMenuDrive';
        dv.textContent = (DRIVE_LABEL[driveNow] || DRIVE_LABEL['not-connected'])[0];
        if (driveNow === 'connected') dv.disabled = true;
        dv.addEventListener('click', function () { closeMenu(false); driveClick(); });
        m.appendChild(dv);
      }
      // View as (who-sees.js PREVIEWS): the owner looks at the workspace as a teammate would see it
      var real = shell.me && (shell.me.real || shell.me), list = (global.GVC_SEES && global.GVC_SEES.PREVIEWS) || [];
      if (real && real.role === 'owner' && list.length) {
        var vh = doc.createElement('p'); vh.className = 'menu-h'; vh.textContent = 'View as';
        m.appendChild(vh);
        if (shell.me.preview) m.appendChild(viewBtn('', 'Back to my view', ''));
        list.forEach(function (x) { m.appendChild(viewBtn(x.key, x.label, x.note)); });
      }
      // on a phone the sync rows open from here (the owner's, as on a computer)
      if (!mini.hidden) {
        var sy = doc.createElement('button'); sy.type = 'button'; sy.className = 'ph-only menu-sync'; sy.id = 'wsMenuSync';
        sy.innerHTML = '<span class="' + mini.querySelector('.dot').className + '"></span>' + esc(mini.querySelector('.sync-mini-l').textContent);
        sy.addEventListener('click', function (e) { e.stopPropagation(); closeMenu(false); top.classList.add('sync-open'); mini.setAttribute('aria-expanded', 'true'); if (global.GVC_SHEET) global.GVC_SHEET.dress(syncBox, closeSyncBox, 'Sync'); });
        m.insertBefore(sy, p.nextSibling);
      }
      m.appendChild(b); top.appendChild(m);
      if (global.GVC_SHEET) global.GVC_SHEET.dress(m, function () { closeMenu(true); }, 'Your account');
      me.setAttribute('aria-expanded', 'true');
      doc.addEventListener('keydown', onKey); doc.addEventListener('click', onOutside, true);
    });
    /* View as: kept for this tab only (session storage); a reload draws every page as that person */
    function viewAs(key) {
      try { if (key) global.sessionStorage.setItem(P.VIEW_AS, key); else global.sessionStorage.removeItem(P.VIEW_AS); } catch (e) { /* no storage: nothing to set */ }
    }
    function viewBtn(key, label, note) {
      var b = doc.createElement('button'); b.type = 'button'; b.setAttribute('data-viewas', key);
      b.textContent = label;
      if (note) { var s = doc.createElement('small'); s.textContent = note; b.appendChild(s); }
      if (shell.me && shell.me.previewKey === key) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', function () { viewAs(key); global.location.reload(); });
      return b;
    }
    /* the one-line bar while the owner views as someone: who, the way back, and that saving is still the owner's */
    function viewBar(w) {
      var old = doc.getElementById('viewAsBar'); if (old) old.remove();
      if (!w || !w.preview || !main) return;
      var bar = doc.createElement('div'); bar.id = 'viewAsBar'; bar.className = 'viewas'; bar.setAttribute('role', 'status');
      var t = doc.createElement('span'); t.innerHTML = 'Viewing as <b>' + esc(w.name) + '</b> (' + esc(w.previewNote) + ')<span class="viewas-x">. Anything you save is still saved as you.</span>';
      var back = doc.createElement('button'); back.type = 'button'; back.className = 'b sm'; back.id = 'viewAsBack'; back.innerHTML = 'Back<span class="viewas-x"> to my view</span>';
      back.addEventListener('click', function () { viewAs(''); global.location.reload(); });
      bar.append(t, back);
      main.insertBefore(bar, main.firstChild);
    }
    shell.paintMe = paintMe;
    paintMe();
    // back from Google without a sign-in: the box again, saying so
    if (P && P.googleFailed && P.googleFailed()) P.askSignIn('Sign in to open the workspace.').then(function (ok) { if (ok) global.location.reload(); });

    /* the DE sync status for the footer, on every page */
    // only a person whose side panel has the sync rows (the owner) reads them: nobody else's page asks for what it hides
    shell.refreshSync = function () {
     if (!(P && P.signedIn() && global.GVC_WS)) return;
     P.whoAmI().then(function (w) { return global.GVC_SEES ? !!(w && !w.checkFailed && global.GVC_SEES.of(w).syncs) : true; }, function () { return false; }).then(function (yes) {
      if (!yes) return;
      P.call('/rest/v1/sync_runs?select=kind,started_at,ok,errors&kind=eq.de&order=started_at.desc&limit=1')
        .then(function (rows) { shell.setSync(global.GVC_WS.syncHealth((rows || [])[0] || null, new Date())); },
          function () { shell.setSync({ state: 'never', text: 'DE sync status unknown' }); });
      var asanaRun = P.call('/rest/v1/sync_runs?select=kind,started_at,ok,errors&kind=eq.asana&order=started_at.desc&limit=1');
      // before migration 0026 there is no sync_state: that read fails or is empty, and the pill keeps today's words
      var asanaState = P.call('/rest/v1/sync_state?select=kind,checked_at,ok,detail&kind=eq.asana-events&limit=1').then(function (rows) { return (rows || [])[0] || null; }, function () { return null; });
      Promise.all([asanaRun, asanaState])
        .then(function (r) { shell.setAsana(global.GVC_WS.asanaStatus(r[1], (r[0] || [])[0] || null, new Date())); },
          function () { shell.setAsana({ state: 'never', text: 'Asana sync status unknown' }); });
     });
    };
    if (P && P.signedIn() && global.GVC_WS) shell.refreshSync();
    else { shell.setSync({ state: 'never', text: 'Sign in to see the DE sync' }); shell.setAsana({ state: 'never', text: '' }); }
    return shell;
  }

  /* POST /sync → one plain line; each part is read on its own */
  function part(name, x) {
    if (!x) return name + ' didn\'t answer.';
    if (!x.ok) return name + ' didn\'t sync: ' + String(x.aborted || x.error || 'no reason given').replace(/\.$/, '') + '.';
    var n = +x.changes || 0, made = name === 'Asana' && +x.created ? ', ' + x.created + ' new listing' + (+x.created === 1 ? '' : 's') : '';
    return name + ': ' + n + ' change' + (n === 1 ? '' : 's') + made + '.';
  }
  function syncWords(r) {
    r = r || {};
    if (!r.asana && !r.de) return r.error || 'Sync failed.';
    return part('Asana', r.asana) + ' ' + part('DE', r.de);
  }

  /* a signed-in account with no role on the team list reads nothing (row security): say so (tune-up B5) */
  var NOT_ON_TEAM = 'This Google account isn\'t on the GVC team list. Press your name or initials, choose Sign out, then use your GVC account, or ask Matt to add you.';
  var CANT_CHECK = 'Couldn\'t check your account just now. Reload the page to try again.';
  function onTeam() {
    return global.GVC_PROPS.whoAmI().then(function (w) {
      if (w && w.checkFailed) return null;
      return !!(w && w.role);
    }, function (e) { return e && (e.reach || e instanceof TypeError) ? null : true; });   // a dropped connection is the browser's own TypeError; signed out is neither, and the page shows its sign-in
  }

  /* ---------- a page that couldn't draw (Jonathan's walkthrough, B1) ----------
     A script that didn't arrive (one fails to load while a new version is being published) or a fault in the page's own code is
     never shown as code ("Cannot read properties of undefined"): one plain line and a Reload link, the detail to the console.
     A dropped connection says so. A missing script wins over a dropped connection (the cause is ours, not the network's).
     What the database itself said (a refusal, a missing table) is still shown as it is. */
  function missing(needs) { return (needs || []).filter(function (k) { return !global[k]; }); }
  function couldntLoad(o) {
    var gone = missing(o.needs), e = o.e;
    var net = !gone.length && !!e && (e.reach || (e instanceof TypeError && /fetch|network|load failed/i.test(e.message || '')));   // nothing answered: property-library.js's own mark, or the browser's words for a dropped connection
    var slip = !net && (!e || e instanceof TypeError || e instanceof ReferenceError || e instanceof RangeError || e instanceof SyntaxError || gone.length > 0);
    if ((slip || net) && global.console) global.console.error(o.title, gone, e);
    var reload = ' <a class="link" id="reloadBtn" href="' + esc(global.location.pathname + global.location.search) + '">Reload the page</a>';
    var doc = global.document;
    // a page stopped before it mounted the shell has no side panel yet: give it one, so there is somewhere to go
    if (!mounted) { try { mount({ noDrive: true }); } catch (x) { /* the card below still shows */ } }
    if (o.hide) o.hide.hidden = true;
    o.host.hidden = false;
    o.host.innerHTML = '<div class="card empty" id="couldntLoad"' + (o.style ? ' style="' + o.style + '"' : '') + '><b>' + esc(o.title) + '</b>' +
      (net ? 'We couldn\'t reach the workspace. Check your connection.' + reload : slip ? 'Part of the page didn\'t arrive.' + reload : esc(e && e.message || 'Try again in a moment.')) + '</div>';
    doc.body.classList.add('who-ready');   // main waits for whoAmI; this line must show now
    return net ? 'net' : slip ? 'slip' : 'said';
  }

  global.GVC_SHELL = { HOMES: HOMES, homeOf: homeOf, mount: mount, helper: helper, syncWords: syncWords, onTeam: onTeam, NOT_ON_TEAM: NOT_ON_TEAM, CANT_CHECK: CANT_CHECK, missing: missing, couldntLoad: couldntLoad };
  global.GVC_ICON = icon;
  global.GVC_ESC = esc;
  global.GVC_SYNCB = syncBadges;
  global.GVC_FACES = faces;
})(window);
