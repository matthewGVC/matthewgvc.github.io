/* ============================================================
   WORKSPACE JOB LISTS: the Resell tab (listings, rentals, pitches). New Dev draws its own board
   (assets/js/new-dev-board.js).
   Resell is one row per place (GVC_PLACES.shown): the row opens its lead deal,
   with a chip for each other live deal and its past deals counted. A place
   shows when any of its deals passes the filters. Our own purchases stay off.
   Scope (stage 8): jobs are built, then cut with GVC_SEES' inList; the sync badges are Matt's alone; the Errors count is the lines this person sees.
   On a phone the table is a list of its own (phoneList): one group at a time, as rows or as photo cards.
   Needs: photo.js, property-library.js, roster.js, who-sees.js, workspace-data.js, places.js, workspace-shell.js.
   ============================================================ */
(function () {
  'use strict';
  // a script that didn't arrive says so in plain words before anything runs (the shell's shared line; if the shell itself is the one missing, this inline one)
  var NEEDS = ['GVC_PROPS', 'GVC_WS', 'GVC_SEES', 'GVC_PLACES', 'GVC_SKEL', 'GVC_SEEK', 'GVC_PHOTO'];
  var GATE = document.getElementById('gate'), BOARD = document.getElementById('board');
  if (!window.GVC_SHELL) { BOARD.hidden = true; GATE.hidden = false; GATE.innerHTML = '<div class="card empty" id="couldntLoad"><b>The listings couldn\'t load</b>Part of the page didn\'t arrive. <a class="link" id="reloadBtn" href="">Reload the page</a></div>'; document.body.classList.add('who-ready'); return; }
  if (GVC_SHELL.missing(NEEDS).length) { GVC_SHELL.couldntLoad({ host: GATE, hide: BOARD, title: 'The listings couldn\'t load', needs: NEEDS }); return; }
  var P = window.GVC_PROPS, W = window.GVC_WS, I = window.GVC_ICON, esc = window.GVC_ESC, $ = function (id) { return document.getElementById(id); };
  // a property that belongs to a development (its own sale listing) is new dev, not resell (Matt, 10-29);
  // our own purchases (side 'buy') are on neither
  // except a new development home that has become a listing (D169), in this person's own states
  var mine = function (j) { return j.type !== 'development' && (!j.devProjectId || (j.ownListing && S.inState(j))) && j.side !== 'buy'; };
  var f = Object.assign({ market: '', type: '', q: '' }, GVC_SEEK.kept()), data = null, agentsOf = {}, postsBy = {}, S = null;   // S: what this person sees (GVC_SEES.of(whoAmI()))
  /* column sorting: no column chosen = by stage in the order a deal moves (Prep, Active, Accepted offer, In contract; as the Overview groups them), pitches last, then by name */
  var sort = { key: null, dir: 1 };
  // [key, heading, classes, no sort]; hide-900 / hide-1180 drop a column on a narrow window (the design's own rule)
  var colsAll = [['name', 'Listing', ''], ['type', 'Type', 'hide-900'], ['market', 'Market', 'hide-900'], ['stage', 'Stage', ''], ['price', 'Price', 'r'], ['agents', 'Agents', ''],
    // each listing's social posts from Asana's Social Media project (posted, and how many are coming)
    ['posts', 'Posts', 'r hide-1180'], ['de', 'DE status', 'r']];
  function cols() { return colsAll; }
  var TYPE_WORD = { listing: 'Sale', rental: 'Rental', pitch: 'Pitch', development: 'Development' };
  var num = function (s) { var n = Number(String(s || '').replace(/[^0-9.]/g, '')); return s && !isNaN(n) ? n : null; };
  var SORT_BY = {
    name: function (j) { return String(j.name || '').toLowerCase(); },
    type: function (j) { return TYPE_WORD[j.type] || ''; },
    market: function (j) { return j.market || ''; },
    stage: function (j) { var i = (W.STAGES || []).indexOf(j.stage); return i === -1 ? 999 : i; },
    price: function (j) { return num(j.price); },
    agents: function (j) { return (agentsOf[j.id] || []).join(', ').toLowerCase(); },
    de: function (j) { return deWord(j); },
    posts: function (j) { var p = postsBy[j.id]; return p ? p.posted.length : 0; }   // as the cell shows it
  };
  function heads() {
    $('heads').innerHTML = cols().map(function (c) {
      var on = sort.key === c[0], arrow = on ? (sort.dir === 1 ? ' ↑' : ' ↓') : ' ↕';
      if (c[3]) return '<th' + (c[2] ? ' class="' + c[2] + '"' : '') + '>' + c[1] + '</th>';
      return '<th' + (c[2] ? ' class="' + c[2] + '"' : '') + (on ? ' aria-sort="' + (sort.dir === 1 ? 'ascending' : 'descending') + '"' : '') + '>' +
        '<button type="button" class="sortb" data-sort="' + c[0] + '">' + c[1] + '<span class="arr" aria-hidden="true">' + arrow + '</span></button></th>';
    }).join('');
    $('sortedBy').textContent = sort.key ? 'Sorted by ' + colsAll.filter(function (c) { return c[0] === sort.key; })[0][1].replace(/^[A-Z](?=[a-z])/, function (c) { return c.toLowerCase(); }) : 'Sorted by stage';
  }
  heads();
  $('heads').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-sort]'); if (!b) return;
    var k = b.dataset.sort;
    // a first click sorts A to Z (prices and stages high/late first reads better for money: price starts high to low)
    if (sort.key === k) sort.dir = -sort.dir; else { sort.key = k; sort.dir = k === 'price' ? -1 : 1; }
    heads(); if (data) render();
    var again = $('heads').querySelector('button[data-sort="' + k + '"]'); if (again) again.focus();
  });
  var today = W.today();
  /* a phone's: the groups a deal moves through, one at a time, the first with something in it until one is picked */
  var PHONE = window.matchMedia('(max-width:720px)');
  var GROUPS = [['live', 'Active'], ['contract', 'In a deal'], ['prep', 'Prep'], ['pitch', 'Pitches'], ['other', 'Other']];
  function groupOf(j) { return j.type === 'pitch' ? 'pitch' : j.stage === 'Live' ? 'live' : j.stage === 'Prep' ? 'prep' : j.stage === 'Accepted offer' || j.stage === 'In contract' ? 'contract' : 'other'; }
  var asCards = false; try { asCards = localStorage.getItem('gvc.resell.cards') === '1'; } catch (e) { /* a list */ }
  var TYPES = [['', 'All'], ['listing', 'Listings'], ['pitch', 'Pitches']];
  $('si').innerHTML = I('search');
  var shell = GVC_SHELL.mount({});

  function rest(path) { return P.call('/rest/v1' + path); }
  function gate(title, text, button) {
    $('board').hidden = true; $('gate').hidden = false;
    $('gate').innerHTML = '<div class="card empty"><b>' + esc(title) + '</b>' + esc(text) + (button ? '<div style="margin-top:14px"><button class="b primary" type="button" id="gateBtn">' + esc(button) + '</button></div>' : '') + '</div>';
  }
  // a Google account that isn't on the team reads nothing at all: say that, never "No listings yet"
  function load() {
    return GVC_SHELL.onTeam().then(function (ok) {
      if (ok) return read();
      if (ok === null) return gate('Couldn\'t check your account', GVC_SHELL.CANT_CHECK);
      gate('Not on the team list', GVC_SHELL.NOT_ON_TEAM);
    });
  }
  function read() {
    return Promise.all([
      P.whoAmI().then(function (w) { if (w && w.checkFailed) throw new Error(GVC_SHELL.CANT_CHECK); return GVC_SEES.of(w); }),   // a check that failed is never an empty list: the page says it couldn't load
      rest('/properties?select=id,slug,label,core,kind,market,stage,stage_source,de,de_status,de_stage,de_listing_id,dev_project_id,drive_folder,folder_state,scan,photo_order,asana_gid,asana,milestones,match,version,place_id,side,created_at&stage=not.is.null'),
      rest('/pitches?select=*'), rest('/dev_projects?select=id,slug,label,market,status,archived_at,house_listing_id,match,folder_state,drive_folder,asana_project_gid,homes:facts->homes'),   // the house fold and the Errors count only
      rest('/changes?select=id,property_id,pitch_id,dev_project_id,at,field,old_value,new_value,note,source&order=at.desc&limit=2000'),
      // unreadable (0012 not run yet) means no counts, never a broken list
      rest('/asana_tasks?kind=eq.post&property_id=not.is.null&select=property_id,dev_project_id,completed_at,due_on,fields').catch(function () { return []; })
    ]).then(function (r) {
      S = r[0]; r = r.slice(1); visCache = null;
      data = { properties: r[0] || [], pitches: r[1] || [], devProjects: S.devRows(r[2]), changes: r[3] || [] };
      var byJob = {};
      (r[4] || []).forEach(function (x) { var id = x.property_id; if (id) (byJob[id] = byJob[id] || []).push(x); });
      postsBy = {};
      Object.keys(byJob).forEach(function (id) { postsBy[id] = W.postsOf(byJob[id]); });
      (data.properties).forEach(function (p) {
        agentsOf[p.id] = ((p.core || {}).agentIds || []).map(function (id) { var a = window.GVC_AGENT && GVC_AGENT(id); return a ? a.name : null; }).filter(Boolean);
      });
      paintMarkets(); heads();
      $('gate').hidden = true; $('board').hidden = false; render();
      shell.readRentals(built().filter(mine)).then(function (some) { if (some) render(); });   // "Also for rent" (GVC_WS.alsoRent)
      // the count beside Errors in the side panel: the error lines this person sees, as the Errors page counts them
      shell.setErrors(built().filter(function (j) { return j.type !== 'development' || W.isLiveDev(j); }).reduce(function (n, j) { return n + errN(j); }, 0));   // live developments only, as the Errors page
    }, function (e) {
      if (e.status && !e.reach && e.status !== 401 && e.status !== 403) { console.warn('The database refused a read (a passing fault, or a migration that has not been applied):', e.message); gate('The listings couldn\'t load', 'Nothing is lost. Try again in a moment; if it keeps happening, tell Matt.', 'Reload the page'); $('gateBtn').onclick = function () { window.location.reload(); }; }
      else GVC_SHELL.couldntLoad({ host: GATE, hide: BOARD, title: 'The listings couldn\'t load', e: e, needs: NEEDS });
    });
  }
  // scope is applied to built jobs, never to raw rows
  function built(opts) { return W.buildJobs(data, today, opts).filter(S.inList); }
  function errN(j) { return (j.match || []).filter(function (m) { return S.errorInScope(m, j); }).length; }
  // the past deals a place counts are only those this person may list
  var visCache = null;
  function visibleRows() {
    if (visCache) return visCache;
    var ok = {}; built({ archived: true }).forEach(function (j) { ok[j.id] = true; });
    return (visCache = data.properties.filter(function (r) { return ok[r.id]; }));
  }
  // market buttons: every state = All · NYC · NJ · FL; two states = Both · each; one state = none
  function paintMarkets() {
    var mk = S.markets, all = GVC_MARKETS.CODES, btns = null;
    if (mk === null) btns = [['', 'All']].concat(all.map(function (m) { return [m, m]; }));
    else if (mk.length > 1) btns = [['', mk.length === 2 ? 'Both' : 'All']].concat(all.filter(function (m) { return mk.indexOf(m) !== -1; }).map(function (m) { return [m, m]; }));
    if (!btns || !btns.some(function (b) { return b[0] === f.market; })) f.market = '';
    $('mkt').innerHTML = btns ? btns.map(function (b) { return '<button type="button" aria-pressed="' + (b[0] === f.market) + '" data-v="' + b[0] + '">' + b[1] + '</button>'; }).join('') : '';
    $('mkt').hidden = !btns;
    $('mktPickL').hidden = !btns;   // the same choice on a phone, as its own list
    $('mktPick').innerHTML = (btns || []).map(function (b) { return '<option value="' + b[0] + '"' + (b[0] === f.market ? ' selected' : '') + '>' + (b[0] ? esc(GVC_MARKETS.name(b[0])) : b[1] + ' markets') + '</option>'; }).join('');
  }
  function postsCell(p) {
    if (!p || (!p.posted.length && !p.coming.length)) return '<span class="soft">0</span>';
    return esc(p.posted.length) + (p.coming.length ? '<small>' + esc(p.coming.length) + ' coming</small>' : '');
  }
  // one cell: its column's classes, and its heading as data-label (a phone shows it before the value)
  function td(key, html, cls) {
    var c = colsAll.filter(function (x) { return x[0] === key; })[0];
    var k = [cls || '', c[2]].join(' ').trim(), label = window.GVC_WORDS ? GVC_WORDS.plain(c[1]) : c[1];   // an attribute: words.js's tidy never sees it
    return '<td' + (k ? ' class="' + k + '"' : '') + ' data-label="' + esc(label) + '">' + html + '</td>';
  }
  function stageCell(j, more) {
    var pctv = j.steps.length ? Math.max(0, (j.stageIdx + 1) / j.steps.length * 100) : 0;
    return '<span class="chip ' + j.chip + '"' + (j.phaseNow ? ' title="Now: ' + esc(j.phaseNow) + '"' : '') + '>' + esc(j.phase || j.stage) + '</span>' + (more || '') +
      '<div class="track"><i class="' + (j.chip === 'contract' ? 'c' : '') + '" style="width:' + pctv + '%"></i></div>';
  }
  /* Elliman's status, or since when it has not shown a home it had (M44): the last status it gave is out of date then */
  function deWord(j) { return W.offElliman(j).replace(/^Not on Elliman/, 'Gone') || W.deLabel(j.deStatus) || ''; }
  function rows(all, js) { return GVC_PLACES.shown(all, js, visibleRows()); }
  function pass(j) {
    return (!f.market || j.market === f.market) && (!f.type || j.type === f.type || (f.type === 'listing' && j.type === 'rental')) && (!f.q || GVC_SEEK.match(f.q, [j.name, j.place || '', j.market || ''].concat(agentsOf[j.id] || []).join(' ')));
  }
  /* the owner's one mark on a row: only what is wrong (a link that is missing or broken), never a tick for what is fine */
  function warnOf(j) {
    if (j.type === 'pitch') return '';   // a pitch has no folder or Elliman listing to link yet
    // the Elliman column already says "Not on Elliman": the line under the name keeps to the folder and Asana
    var bad = (j.sync || []).filter(function (b) { return b.ok === false && b.src !== 'Elliman' && b.src !== 'DE'; });
    return bad.length ? '<small class="nm-w">' + esc(bad.map(function (b) { return b.src + ': ' + b.why; }).join(' · ')) + '</small>' : '';
  }
  function byName(a, b) { return String(a.name || '').localeCompare(String(b.name || ''), undefined, { numeric: true }); }
  /* late first, then the soonest date, then the newest "since" */
  function byDate(a, b) {
    var x = W.closingDate(a, today) || {}, y = W.closingDate(b, today) || {}, r = function (k) { return k.kind === 'late' ? 0 : k.on && k.on >= today ? 1 : 2; };
    var p = r(x), q = r(y), m = String(x.on || ''), n = String(y.on || '');
    return (p - q) || (m === n ? 0 : !m ? 1 : !n ? -1 : (m < n ? -1 : 1) * (p === 2 ? -1 : 1)) || byName(a, b);
  }
  var PHONE_SORT = { date: byDate, name: byName, price: function (a, b) { var x = num(a.price) || 0, y = num(b.price) || 0; return y - x || byName(a, b); } };
  function phoneList(all) {
    var inM = rows(all, all.filter(function (j) { return !f.market || j.market === f.market; })), n = {};
    inM.forEach(function (g) { var k = groupOf(g.lead); n[k] = (n[k] || 0) + 1; });
    var has = GROUPS.filter(function (G) { return n[G[0]]; }), on = f.grp || (has[0] || GROUPS[0])[0];
    $('grps').innerHTML = GROUPS.filter(function (G) { return G[0] !== 'other' || n.other || on === 'other'; }).map(function (G) { return '<button type="button" data-v="' + G[0] + '" aria-pressed="' + (G[0] === on) + '">' + G[1] + ' ' + (n[G[0]] || 0) + '</button>'; }).join('');
    $('mktPick').value = f.market; var o = $('mktPick').selectedOptions[0]; $('mktNow').textContent = o ? o.textContent : '';
    $('srtPick').value = f.by || 'date'; $('srtNow').textContent = $('srtPick').selectedOptions[0].textContent;
    var cards = asCards && on !== 'pitch';
    $('viewBtn').hidden = on === 'pitch'; $('viewBtn').innerHTML = '<i class="ph ph-' + (cards ? 'rows' : 'squares-four') + '" aria-hidden="true"></i>'; $('viewBtn').setAttribute('aria-label', cards ? 'Show as a list' : 'Show as photos');
    var gs = inM.filter(function (g) { return groupOf(g.lead) === on; }).sort(function (a, b) { return (PHONE_SORT[f.by] || byDate)(a.lead, b.lead); });
    $('list').innerHTML = !gs.length ? '<div class="empty">' + (all.length ? '<b>Nothing here</b><button class="b" type="button" data-clear>Show every market</button>' : '<b>No listings yet</b>' + (S.can('folders') ? '<a class="link" href="../add-place/">Add a property/building</a>' : 'They show here once one is started.')) + '</div>'
      : '<div class="' + (cards ? 'hcs' : 'rss') + '">' + gs.map(function (g) { return phoneRow(g, cards); }).join('') + '</div>';
  }
  function phoneRow(g, card) {
    var j = g.lead, pitch = j.type === 'pitch', d = pitch ? { text: j.pitchedOn ? 'Pitched ' + W.fmtDay(j.pitchedOn) : '', tone: '' } : W.dateLine(j, today), el = pitch ? null : W.ellimanWord(j);
    var g1 = groupOf(j), what = [g1 === 'contract' || g1 === 'other' ? j.phase || j.stage : '', !f.market && !(S.markets && S.markets.length === 1) && !j.place ? j.market : '', j.type === 'rental' ? 'Rental' : '', W.roomsOf(j).replace(/^s/, 'S'), j.place, W.alsoRentWord(j, shell.rentals), g.history ? g.history + ' past deal' + (g.history === 1 ? '' : 's') : ''].filter(Boolean).join(', ');
    var more = g.live.filter(function (x) { return x !== j; }).map(function (x) { return '<span class="chip ' + x.chip + '">' + esc(GVC_PLACES.dealWord(x)) + '</span>'; }).join('');
    var faces = (j.agentIds || []).length ? window.GVC_FACES(j.agentIds.slice(0, 3)) : '', pic = GVC_PHOTO.html({ name: j.name, cover: j.cover }, { w: 240 });
    var name = '<b data-raw>' + esc(j.name) + '</b>', tail = (d.text ? '<span class="pj-d ' + d.tone + '">' + esc(d.text) + '</span>' : '') + (el ? '<span class="rs-el' + (el.soon ? ' soon' : '') + '">' + esc(el.text) + '</span>' : '') + (S.syncs ? warnOf(j) : '');
    if (card) return '<a class="hc" href="../' + esc(j.href) + '">' + pic + faces + '<span class="hc-n">' + name + more + '</span><span class="pj-m">' + esc([j.price, what].filter(Boolean).join(', ')) + '</span>' + tail + '</a>';
    return '<a class="rs" href="../' + esc(j.href) + '">' + pic + '<span class="rs-b"><span class="rs-n">' + name + (j.price ? '<span>' + esc(j.price) + '</span>' : '') + '</span><small>' + esc(what) + '</small>' + tail + more + faces + '</span></a>';
  }
  PHONE.addEventListener('change', function () { if (data) render(); });
  $('grps').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; f.grp = b.dataset.v; render(); $('grps').querySelector('[aria-pressed="true"]').focus(); });
  $('mktPick').addEventListener('change', function () { f.market = this.value; if (data) { paintMarkets(); render(); } });
  $('srtPick').addEventListener('change', function () { f.by = this.value; if (data) render(); });
  $('viewBtn').addEventListener('click', function () { asCards = !asCards; try { localStorage.setItem('gvc.resell.cards', asCards ? '1' : ''); } catch (e) { /* for this visit */ } render(); });
  $('list').addEventListener('click', function (e) { if (e.target.closest('[data-clear]')) { f.market = ''; f.grp = ''; paintMarkets(); render(); } });

  function render() {
    GVC_SEEK.keep(f);
    // live deals only: a closed one (Sold, Rented, Off market) is under the Overview's Show archived
    var all = built().filter(mine).filter(function (j) { return !j.closed; });
    if (PHONE.matches) phoneList(all);
    // built once, then updated in place so a keyboard user keeps focus on the button they pressed
    if (TYPES.length && !$('typ').children.length) $('typ').innerHTML = TYPES.map(function (t) { return '<button type="button" data-v="' + t[0] + '">' + t[1] + '<span class="n"></span></button>'; }).join('');
    TYPES.forEach(function (t, i) {
      var b = $('typ').children[i];
      b.setAttribute('aria-pressed', f.type === t[0]);
      b.querySelector('.n').textContent = rows(all, all.filter(function (j) { return !t[0] || j.type === t[0] || (t[0] === 'listing' && j.type === 'rental'); })).length;
    });
    var near = function (j) { var i = (W.STAGES || []).indexOf(j.stage); return j.type === 'pitch' ? 99 : i === -1 ? 98 : i; };   // the order a deal moves in; a stage the list doesn't know just before the pitches, which are last
    var byLast = function (a, b) { return (near(a) - near(b)) || SORT_BY.name(a).localeCompare(SORT_BY.name(b), undefined, { numeric: true }); };
    var rs = rows(all, all.filter(pass)).sort(function (g, h) {
      var a = g.lead, b = h.lead;
      if (!sort.key) return byLast(a, b);
      var x = SORT_BY[sort.key](a), y = SORT_BY[sort.key](b);
      if (x === y || (x == null && y == null)) return byLast(a, b);
      if (x == null || x === '') return 1;   // blanks always last, whichever way
      if (y == null || y === '') return -1;
      return (typeof x === 'string' ? x.localeCompare(y) : (x > y ? 1 : -1)) * sort.dir;
    });
    $('rows').innerHTML = rs.length ? rs.map(function (g) {
      var j = g.lead, small = [j.place || (j.folder ? '' : 'No folder linked'), W.alsoRentWord(j, shell.rentals), g.history ? g.history + ' past deal' + (g.history === 1 ? '' : 's') : ''].filter(Boolean).join(' · ');
      var more = g.live.filter(function (d) { return d !== j; }).map(function (d) { return ' <span class="chip ' + d.chip + '">' + esc(GVC_PLACES.dealWord(d)) + '</span>'; }).join('');
      var ag = agentsOf[j.id] || [];
      return '<tr><td class="nm">' + (PHONE.matches ? '' : GVC_PHOTO.html({ name: j.name, cover: j.cover }, { w: 240 })) + '<a href="../' + esc(j.href) + '">' + esc(j.name) + '</a><small>' + esc(small) + '</small>' + (S.syncs ? warnOf(j) : '') + '</td>' +
        td('type', esc(TYPE_WORD[j.type])) + td('market', esc(j.market)) +
        '<td class="stg" data-label="Stage">' + stageCell(j, more) + '</td>' +
        td('price', j.price ? esc(j.price) : '<span class="soft">Not set</span>', 'price') +
        td('agents', (j.agentIds || []).length ? window.GVC_FACES(j.agentIds) : ag.length ? '<span class="soft">' + esc(ag.join(', ')) + ' (from Asana)</span>' : '<span class="soft">Not set</span>') +
        td('posts', j.type === 'pitch' ? '' : postsCell(postsBy[j.id]), 'posts') +
        td('de', W.deLabel(j.deStatus) || j.type !== 'pitch' ? '<span class="chip">' + esc(deWord(j) || 'Not on DE') + '</span>' : '') + '</tr>';
    }).join('') : '<tr><td colspan="' + cols().length + '" class="empty">' + (all.length ? '<b>Nothing here matches</b>A home in a development is under <a class="link" href="../new-dev/">New Dev</a>. <button class="b" type="button" data-clear>Show everything</button>' : '<b>No listings yet</b>' + (S.can('folders') ? '<a class="link" href="../add-place/">Add a property/building</a>' : 'They show here once one is started.')) + '</td></tr>';
    $('count').textContent = rs.length + ' of ' + rows(all, all).length + ' listings';
    var tl = W.taskFlags(all);
    $('n2').innerHTML = tl.length ? tl.map(function (t) { return '<li><a href="../' + esc(t.href) + '">' + esc(t.job) + '</a><span>' + esc(t.text) + '</span></li>'; }).join('') : '<li class="soft">Everything is linked.</li>';
    var ps = all.filter(function (j) { return j.type === 'pitch'; });
    if ($('n3')) $('n3').innerHTML = ps.length ? ps.map(function (j) { return '<li><a href="../' + esc(j.href) + '">' + esc(j.name) + '</a><span>' + esc(j.pitchedOn ? W.fmtDay(j.pitchedOn) : '') + '</span></li>'; }).join('') : '<li class="soft">No open pitches.</li>';
  }
  if ($('typ')) $('typ').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; f.type = b.dataset.v; render(); });
  $('mkt').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    this.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); });
    f.market = b.dataset.v; if (data) render();
  });
  $('wsSearch').value = f.q;
  $('rows').addEventListener('click', function (e) {
    if (!e.target.closest('[data-clear]')) return;
    f.q = ''; f.type = ''; f.market = ''; $('wsSearch').value = ''; paintMarkets(); render(); $('wsSearch').focus();
  });
  $('wsSearch').addEventListener('input', function () { f.q = this.value.trim().toLowerCase(); if (data) render(); });

  // Add a property/building: the owner's, admins' and ops managers' (Matt, 2026-12-11 and 2026-12-22), so the link shows for them only
  function addPlaceLink() {
    var a = $('addPlace');
    if (!a || !window.GVC_SEES) return;
    P.whoAmI().then(function (me) { a.hidden = !(me && GVC_SEES.can(me, 'folders'));
      if (a.hidden || $('addTop')) return;
      var t = document.createElement('a'); t.id = 'addTop'; t.className = 'ph-add ph-only'; t.href = a.getAttribute('href'); t.setAttribute('aria-label', a.textContent); t.innerHTML = '<i class="ph ph-plus" aria-hidden="true"></i>';
      $('wsSearchBtn').before(t); }, function () { /* no link */ });
  }
  if (P.signedIn()) { $('board').hidden = false; if (window.GVC_SKEL) { $('rows').innerHTML = '<tr><td colspan="' + cols().length + '" id="rowsWait"></td></tr>'; GVC_SKEL.show($('rowsWait'), 'table', 8); } load(); addPlaceLink(); }
  else {
    gate('Sign in', 'For the GVC team.', 'Sign in');
    $('gateBtn').addEventListener('click', function () { P.askSignIn('Sign in to open the workspace.').then(function (ok) { if (ok) { shell.paintMe(); load(); addPlaceLink(); } }); });
  }
})();
