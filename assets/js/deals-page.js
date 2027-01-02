/* ============================================================
   THE TRACK RECORD AND THE DEAL SHEETS (workspace/deals/, stage R5). Three views, read-only but for two things: a deal marked as
   fallen through (0065) can be put back (deal_back), and the agent of a buyer's or tenant's deal chosen where Asana names nobody (0083):
     ./               the track record: every closed deal, counted and totalled, by year, building, town or agent
     ./?view=sheets   the deal sheets, found by address
     ./?id=           one deal laid out the way the paper deal sheet is
   A record, not a CRM: no people directory, no search by name, no export.

     GVC_DEALS.mount(host, id, view, from)   an id: that one deal (from 'record': its way back is the track record). No id: view 'sheets' is the sheets' list, else the track record.
                                 Resolves with what it drew: { view: 'none' | 'closed' | 'track' | 'list' | 'deal' | 'missing' | 'failed', ... }

   THE GATE COMES BEFORE EVERY READ. The page asks who is here (the owner's View as included) and then asks
   GVC_SEES whether that person can readTrack and may open the `deals` page. The owner, an admin and an ops manager (readDeals)
   get all of it. AN AGENT AND MARKETING get the track record alone, from team_track_record() (0050): the database gives them no
   price, no day, no deal under contract and no deal sheet, so there is none here to hide; for them the other two views are one
   plain line, and nothing is asked for.
   For anyone else, for no role, an unknown role, or a check that failed, nothing is drawn and no request is made
   (the shell says the page isn't theirs). An ops manager's reads carry their own markets, so another market's rows
   never reach their browser; one with no market gets the empty state and no read.

   What is read, and nothing more:
     the track record   deal_closings, the columns in TRACK below, 1,000 a page and three pages at most (past that it says
                the total is partial), and the buildings' names. For an agent and marketing: team_track_record() alone, read the same way.
     the map    team_deal_points(): an address's key and where it is, nothing about its deals (assets/js/track-map.js draws it)
     the list   deal_records, the thirteen light columns in LIST below: no price, no terms, no person. Newest 1,000. Then, for the
                in-progress sheets alone, what their homes' listings and the track record say now (properties: stage and dates;
                deal_closings: state and day), and, where one home has several sheets, those sheets' tab names: a tab's name holds a client's,
                so only the number in it is ever drawn. The blank form's own tab (TEMPLATE) is not a deal and is not asked for.
     one deal   that record (DEAL below), and only when it came back, its deal_parties (PEOPLE below).
   The id in the address must be shaped like a uuid or nothing is read.

   Everything that came from a deal sheet (addresses, names, firms, terms) is escaped and sits in an element marked
   data-raw, so the workspace's word swaps never rewrite it. Nothing from these tables is put in localStorage,
   sessionStorage or the Ctrl K search, and no script sets the tab's title (an address must not land in browser
   history). The words are assets/js/deal-sheet.js and, with the sums, assets/js/track-record.js.

   PRINT. One thing prints, from one deal's page: the transaction sheet the team sends a deal's attorneys, one US Letter
   page (GVC_DEAL_SHEET.sheetForPrint decides every line on it; names print nowhere else). It is drawn into a hidden
   block in the same pass as the deal, from the record and people just read, so the button makes no request: it calls
   window.print() and nothing more. The workspace keeps no copy and no log of a print. The track record, the list and the
   not-found state print one plain line each, so no price leaves on paper.
   Needs: property-library.js, who-sees.js, workspace-data.js, address-aliases.js, skeleton.js, deal-sheet.js, track-record.js, roster.js.
   ============================================================ */
(function (global) {
  'use strict';

  var CAP = 1000, PAGES = 3;
  var TRACK = 'id,market,state,kind,side,address,unit,town,closed_on,price,agents,building_id,deal_id';
  var FOLD_AT = 30, FEW = 12;
  var LIST = 'id,source,market,side,address,unit,property_name,kind,closing_date,contract_date,place_id,gone_at,fell_at';
  var DEAL = 'id,source,source_tab,market,side,address,unit,property_name,kind,sale_price,shares,closing_date,contract_date,terms,place_id,corrected_at,gone_at,fell_at';
  var KEPT = '&or=(gone_at.is.null,fell_at.not.is.null)';   // a deal that fell through stays in the record after its tab leaves the team's file (0065)
  function kept(r) { return !r.gone_at || !!r.fell_at; }
  var FELL_NO = 'That did not go through. Try again.';
  var PEOPLE = 'role,position,name,firm,address,office,cell,home,fax,phone,email,ours';

  var esc = function (s) { return global.GVC_ESC ? global.GVC_ESC(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  function rest(path) { return global.GVC_PROPS.call('/rest/v1' + path); }
  function fmt(d) { return global.GVC_WS.fmtDayYear(d); }
  function raw(tag, cls, text) { return '<' + tag + (cls ? ' class="' + cls + '"' : '') + ' data-raw>' + esc(text) + '</' + tag + '>'; }
  function has(v) { return v !== null && v !== undefined && String(v).trim() !== ''; }

  /* who is here, and may they read: resolves with their GVC_SEES answer, null (nothing drawn, nothing read), or { failed: a plain line }
     when the account check itself didn't answer: nothing read, and the page says so */
  function gate() {
    return global.GVC_PROPS.whoAmI().then(function (me) {
      if (me && me.checkFailed) return { failed: '' };
      if (!me || !me.role || !global.GVC_SEES) return null;
      var S = global.GVC_SEES.of(me);
      return S.can('readTrack') && S.pageAllowed('deals') ? Object.assign({}, S, { preview: !!me.preview }) : null;
    }, function (e) { return { failed: e && e.signIn ? e.message : '', signIn: !!(e && e.signIn) }; });
  }

  function printLine(text) { return '<p class="dl-print">' + esc(text) + '</p>'; }
  function writers() { return { money: global.GVC_WS.money, date: fmt }; }
  function failedHtml(what, why) {
    return '<div class="card empty dl-screen" id="dlFailed" role="alert"><b>' + esc(what) + '</b>' + esc(why || 'Check your connection, then try again.') + '<div><button class="b" type="button" id="dlRetry">Try again</button></div></div>';
  }

  /* ---------- the track record ---------- */
  /* a deal under way for a buyer or tenant (client_deals(), 0083): its stage, days and agent, its task, and the choice of an agent where Asana
     names nobody. X = { by: { deal id: row }, o, preview, edit: the deal being chosen for }; with no X the line is the plain one */
  function openRow(DS, r, X) {
    var C = global.GVC_CLIENT_DEALS, d = X.by[r.id], to = C.asana(d), none = !(d.agents || []).length, can = none || !!d.chosen_by, label = none ? 'Choose the agent' : 'Change';
    var people = function (n) {
      var now = ((X.edit === r.id && X.picked) || d.agents || [])[n] || '';   // picked: what was chosen here before somebody else's save got in first
      return '<option value="">' + (n ? 'Nobody else' : 'No agent') + '</option>' + (global.GVC_ROSTER || []).slice().sort(function (a, b) { return (b.market === d.market) - (a.market === d.market) || a.name.localeCompare(b.name); })
        .map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === now ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('');
    };
    return '<li data-open="' + esc(r.id) + '"><div class="dl-row tr-row"><span class="tr-what">' + raw('b', '', DS.title(r)) + raw('small', '', C.line(d, X.o)) + raw('small', '', C.whose(d, X.o)) + '</span></div><div class="tr-acts">' +
      (to ? '<a class="lnk" href="' + to + '" target="_blank" rel="noopener" aria-label="' + esc('Open ' + DS.title(r) + ' in Asana') + '">Open in Asana</a>' : '') +
      (can && X.edit !== r.id ? '<button class="lnk" type="button" data-choose aria-label="' + esc(label + ': ' + DS.title(r)) + '"' + (X.preview ? ' disabled' : '') + '>' + label + '</button>' + (X.preview ? '<span>Preview only</span>' : '') : '') + '</div>' +
      (can && X.edit === r.id ? '<form class="tr-whose"><label class="tr-pick"><span>Agent</span><select class="inp" name="a">' + people(0) + '</select></label><label class="tr-pick"><span>Second agent, if shared</span><select class="inp" name="b">' + people(1) + '</select></label>' +
        '<p class="dl-note">An agent sees it on their Overview. Asana isn\'t changed.</p><div class="tr-acts"><button class="b" type="submit" aria-describedby="trMsg">Save</button><button class="b ghost" type="button" data-cancel>Cancel</button></div><p class="tr-msg" id="trMsg" role="status">' + esc((X.edit === r.id && X.told) || '') + '</p></form>' : '') + '</li>';
  }
  function trackRow(T, DS, r, full) {
    var soft = T.soft(r, fmt), price = full && r.state === 'closed' && r.kind === 'sale' ? (Number(r.price) > 0 ? raw('span', 'tr-price', global.GVC_WS.money(r.price)) : '<span class="tr-price tr-none">No price recorded</span>') : '';
    var inside = '<span class="tr-what">' + raw('b', '', DS.title(r)) + (soft ? raw('small', '', soft) : '') + '</span>' + price;
    return '<li>' + (DS.isId(r.deal_id) ? '<a class="dl-row tr-row" href="?id=' + encodeURIComponent(r.deal_id) + '&from=record">' + inside + '</a>' : '<div class="dl-row tr-row">' + inside + '</div>') + '</li>';
  }
  /* { answer: the sentence and its notes, above the choices; list: the deals, under them } */
  function trackResults(T, DS, rows, f, labels, names, opened, full, ix, X) {
    var norm = global.GVC_ADDR && global.GVC_ADDR.normalize, got = T.filter(rows, f, labels, norm), found = got.closed, M = global.GVC_TRACK_MAP, closed = f.at ? found.filter(function (r) { return M.keeps(ix, f.at, r); }) : found, flat = f.q.trim() !== '', few = !!f.at && (!!f.at.spot || closed.length <= FEW);   // a place chosen on the map with a handful of deals: just show them
    var items = function (list) { return '<ul>' + list.map(function (r) { return trackRow(T, DS, r, full); }).join('') + '</ul>'; };
    var openList = function (list) {
      var has = X ? list.filter(function (r) { return X.by[r.id]; }) : [], from = has.length ? global.GVC_CLIENT_DEALS.from(has.map(function (r) { return X.by[r.id]; }), X.o) : '';
      return (from ? '<p class="dl-note tr-from">' + esc(from) + '</p>' : '') + '<ul>' + list.map(function (r) { return X && X.by[r.id] ? openRow(DS, r, X) : trackRow(T, DS, r, full); }).join('') + '</ul>';
    };
    var notes = [f.kind === 'sale' && closed.length && !(f.at && f.at.spot) ? 'Homes we sold and homes we bought for clients.' : '', full ? T.missing(closed, f.kind) : '', f.at && f.at.off ? 'We couldn\'t place these addresses for certain, so they are listed here and left off the map.' : '', f.by === 'agent' && !flat && closed.length ? 'A shared deal is counted under each of its agents.' : '', T.unchecked(closed)].filter(Boolean);
    var where = !f.at || !closed.length ? '' : f.at.off ? ' not on the map' : f.at.spot ? ' at ' + closed[0].address : (/ Side$/.test(f.at.area) ? ' on the ' : / (Village|District)$/.test(f.at.area) ? ' in the ' : ' in ') + f.at.area;
    var html = '', answer = closed.length ? '<p class="tr-say" id="trSay"' + (f.at ? ' data-raw' : '') + '>' + esc(T.sentence(closed, f.kind, where)) + '</p>' + (notes.length ? '<p class="dl-note tr-notes" id="trNotes">' + notes.map(esc).join('<br>') + '</p>' : '') + '<button class="b sm ghost tr-copy" type="button" id="trCopy">Copy the addresses</button>' : '<p class="tr-say" id="trNoMatch">' + (flat ? 'No closed deal matches that.' : f.kind === 'rental' ? 'No rentals here yet.' : 'No closed deals here yet.') + '</p>';
    if (got.open.length && !f.at) html += '<section class="dl-year" id="trOpen"><h2>' + (f.kind === 'sale' ? 'Our buyers\' deals, not counted yet' : 'Our tenants\' deals, not counted yet') + '</h2>' + openList(got.open) + '</section>';
    if (!closed.length) return { answer: answer, list: html, found: found, shown: closed, folds: 0 };
    if (flat || few) return { answer: answer, list: html + '<section class="dl-year" id="trFlat">' + items(closed) + '</section>', found: found, shown: closed, folds: 0 };
    var groups = T.groups(closed, f.by, labels, names, norm), fold = groups.length > 1;   // every fold starts closed (Matt, 2026-12-22); one group alone has nothing to fold
    var most = groups.reduce(function (m, g) { return Math.max(m, g.rows.length); }, 1);
    return { answer: answer, found: found, shown: closed, folds: fold ? groups.length : 0, list: html + groups.map(function (g, i) {
      var head = '<span class="tr-title"' + (g.own ? ' data-raw' : '') + '>' + esc(g.title) + '</span>' + (fold && f.by === 'year' ? '<span class="tr-bar" aria-hidden="true"><i style="--n:' + (g.rows.length / most).toFixed(3) + '"></i></span>' : '') + '<span class="tr-sum">' + esc(T.groupLine(g.rows, f.kind)) + '</span>';
      return fold ? '<details class="dl-year" data-group="' + esc(g.key) + '"' + (opened && opened.indexOf(i) !== -1 ? ' open' : '') + '><summary>' + head + '</summary>' + items(g.rows) + '</details>'
        : '<section class="dl-year" data-group="' + esc(g.key) + '"><h2>' + head + '</h2>' + items(g.rows) + '</section>';
    }).join('') };
  }
  function trackHead(full, more) {
    return '<header class="dl-head"><div class="tr-top"><h1>Track record</h1>' + (full ? '<a class="tr-link" id="trSheets" href="?view=sheets">Deal sheets</a>' : '') + '</div>' + (more || '') + '</header>';
  }
  var TRACK_PRINT = 'The track record is not printed from this page.';
  function pick(id, label, opts) {
    return '<label class="tr-pick" for="' + id + '"><span>' + esc(label) + '</span><select class="inp" id="' + id + '">' + opts.map(function (o) { return '<option value="' + esc(o[0]) + '">' + esc(o[1]) + '</option>'; }).join('') + '</select></label>';
  }
  function drawTrack(host, rows, labels, partial, full, points, under, preview) {
    var T = global.GVC_TRACK, DS = global.GVC_DEAL_SHEET, names = {}, shown = [];
    if (!rows.length) { host.innerHTML = '<div class="dl dl-screen" id="trMain">' + trackHead(full) + '<p class="dl-note" id="trEmpty">No closed deals here yet.</p></div>' + printLine(TRACK_PRINT); return; }
    (global.GVC_ROSTER || []).forEach(function (p) { names[p.id] = p.name; });
    var markets = Object.keys(T.MARKETS).filter(function (m) { return rows.some(function (r) { return r.market === m; }); });
    /* where the person was, for the way back from a deal: the choices, which folds were open (by place, never by name) and the scroll.
       It sits in this history entry only; what was typed in the search is never kept */
    var was = (global.history && global.history.state && global.history.state.track) || {}, opened = Array.isArray(was.open) ? was.open : null;
    var f = { kind: was.kind === 'rental' ? 'rental' : 'sale', market: markets.length > 1 && markets.indexOf(was.market) !== -1 ? was.market : '', by: 'year', q: '', at: null };
    var M = global.GVC_TRACK_MAP, DATA = global.GVC_DEAL_MAP_DATA, ix = M && DATA && points ? M.index(DATA, points) : null, map = null, was_at = was.at;
    if (ix && was_at && (typeof was_at.area === 'string' || (was_at.off === true && rows.some(function (r) { return !M.placeOf(ix, r); })))) f.at = was_at;   // not back to a list that has since emptied
    var can = function () { return T.bys(f.market ? [f.market] : markets); };
    if (can().some(function (o) { return o[0] === was.by; })) f.by = was.by;
    host.innerHTML = '<div class="dl dl-screen" id="trMain">' + trackHead(full,
      '<div id="trAnswer"></div><label class="sr" for="trSearch">Search an address, building or town</label>' +
      '<div class="tr-find"><input class="inp dl-search" id="trSearch" type="search" placeholder="Address, building or town" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">' +
      '<div class="tr-picks">' + pick('trKind', 'Show', [['sale', 'Sales'], ['rental', 'Rentals']]) +
      (markets.length > 1 ? pick('trMarket', 'Market', [['', 'All markets']].concat(markets.map(function (m) { return [m, T.MARKETS[m]]; }))) : '') + '</div></div>') +
      (partial ? '<p class="dl-note" id="trCap">Only the newest ' + rows.length.toLocaleString('en-US') + ' are here, so the total is partial.</p>' : '') +
      (ix ? '<section class="tm" id="trMap" aria-label="Map of the deals"><div id="tmBody"></div><div class="tm-bar" id="tmBar"></div><p class="tm-credit" id="tmCredit"></p></section>' : '') +
      '<div class="tr-listbar" id="trListbar"><label class="tr-group" for="trBy"><span>Group by</span><select class="inp" id="trBy">' + can().map(function (o) { return '<option value="' + esc(o[0]) + '">' + esc(o[1]) + '</option>'; }).join('') + '</select></label><button class="b sm ghost" type="button" id="trFolds" hidden>Expand all</button></div><div id="trResults"></div><p class="sr" id="trStatus" role="status"></p></div>' + printLine(TRACK_PRINT);
    var $ = function (id) { return host.querySelector('#' + id); }, out = $('trResults'), X = null;
    function setUnder(list) { X = null; if (list && global.GVC_CLIENT_DEALS) { X = { by: {}, o: { today: global.GVC_CLIENT_DEALS.nyDay(Date.now()), names: names }, preview: preview, edit: null }; list.forEach(function (d) { if (d) X.by[d.deal] = d; }); } }
    setUnder(under);
    function draw(said) {
      var got = trackResults(T, DS, rows, f, labels, names, opened, full, ix, X);
      if (f.at && !got.found.some(function (r) { return M.keeps(ix, f.at, r); })) { f.at = null; got = trackResults(T, DS, rows, f, labels, names, null, full, ix, X); }   // the place chosen has none of these: the choice goes, never an empty page
      opened = null; shown = got.shown;
      var typed = f.q.trim() !== '';
      if (ix) $('trMap').hidden = typed || !got.found.length;   // a search is its results, and no deals is no map
      out.setAttribute('data-by', f.by); $('trAnswer').innerHTML = got.answer; out.innerHTML = got.list;
      $('trListbar').hidden = !got.found.length || !!out.querySelector('#trFlat');   // one flat list, or none: nothing to group or fold
      foldWords(); if (ix && !typed) drawMap(got.found);
      if (said) { var s = $('trAnswer').querySelector('#trSay, #trNoMatch'); $('trStatus').textContent = s ? s.textContent : ''; }
    }
    /* the homes in view, for a pitch: Ayuen listed about forty by hand for one (email, 2026-12-09). Map Studio reads the list as it is */
    $('trAnswer').addEventListener('click', function (e) {
      if (!e.target.closest('#trCopy')) return;
      var b = $('trCopy'), list = T.addresses(shown, global.GVC_ADDR, global.GVC_STREET.out), clip = global.navigator.clipboard;
      var say = function (words) { $('trStatus').textContent = words; if (!b.isConnected) return; b.textContent = words; global.setTimeout(function () { b.textContent = 'Copy the addresses'; }, 2500); };
      (clip ? clip.writeText(list.join('\n')) : Promise.reject(new Error('no clipboard'))).then(function () { say('Copied ' + list.length.toLocaleString('en-US') + (list.length === 1 ? ' address' : ' addresses')); },
        function () { say('This browser didn\'t copy them'); });
    });
    /* choosing whose deal it is. Only that list is drawn again, so the folds below stay as they are */
    function redrawOpen(id, to) {
      var was = $('trOpen'), box = global.document.createElement('div'); box.innerHTML = trackResults(T, DS, rows, f, labels, names, null, full, ix, X).list;
      var now = box.querySelector('#trOpen'); if (!was || !now) return draw();   // a search or another choice has moved the list on
      was.replaceWith(now); var el = out.querySelector('[data-open="' + id + '"] ' + to); if (el) el.focus();
    }
    out.addEventListener('click', function (e) {
      var li = e.target.closest('[data-open]'), id = li && li.getAttribute('data-open'); if (!li || !X || X.busy) return;
      if (e.target.closest('[data-choose]')) { X.edit = id; X.picked = X.told = null; redrawOpen(id, 'select'); }
      else if (e.target.closest('[data-cancel]')) { X.edit = null; redrawOpen(id, '[data-choose]'); }
    });
    out.addEventListener('submit', function (e) {
      var form = e.target.closest('.tr-whose'); if (!form) return; e.preventDefault(); if (X.preview || form.busy) return;
      var id = form.closest('[data-open]').getAttribute('data-open'), msg = form.querySelector('.tr-msg'), who = [form.elements.a.value, form.elements.b.value].filter(function (x, i, all) { return x && all.indexOf(x) === i; });
      var hold = function (on) { form.busy = X.busy = on; form.querySelectorAll('button, select').forEach(function (b) { b.disabled = on; }); };
      X.picked = who; X.told = null; hold(true); msg.textContent = 'Saving…';
      global.GVC_PROPS.call('/rest/v1/rpc/set_client_deal_agents', { method: 'POST', body: JSON.stringify({ p_deal: id, p_agents: who, p_seen: X.by[id].agents || [] }) }).then(function () {
        return rest('/rpc/client_deals').then(function (list) { setUnder(list); redrawOpen(id, '[data-choose]'); $('trStatus').textContent = 'Saved.'; },
          function () { X.busy = false; msg.textContent = 'Saved. Reload the page to see it.'; });
      }, function (er) {
        var say = function () { hold(false); msg.textContent = (er && er.message) || 'That didn\'t save. Try again.'; };
        if (!er || !/^The agent was changed after/.test(er.message)) return say();
        return rest('/rpc/client_deals').then(function (list) {   // somebody else's save got in first: theirs is shown, and what was picked here stays in the form
          setUnder(list); var d = X && X.by[id];
          if (!d || ((d.agents || []).length && !d.chosen_by)) { redrawOpen(id, 'a'); $('trStatus').textContent = d ? 'Asana names the agent now, so nothing was saved.' : 'This deal has changed since the page opened. Nothing was saved.'; return; }
          X.edit = id; X.picked = who; X.told = 'Not saved. ' + ((d.agents || []).length ? 'The agent was changed while you had this open: ' + global.GVC_CLIENT_DEALS.whose(d, X.o) + '.' : 'The agent was taken off while you had this open.') + ' Save again to use yours.';
          redrawOpen(id, 'button[type="submit"]');   // the button is described by the message, so it is read with it
          if (!out.querySelector('#trMsg')) $('trStatus').textContent = X.told;   // a search or another choice has moved that deal out of sight
        }, say);
      });
    });
    /* one button for every fold: Expand all until all are open, then Collapse all */
    function folds() { return Array.prototype.slice.call(out.querySelectorAll('details')); }
    function foldWords() { var d = folds(), b = $('trFolds'); b.hidden = !d.length; b.textContent = d.length && d.every(function (x) { return x.open; }) ? 'Collapse all' : 'Expand all'; }
    $('trFolds').addEventListener('click', function () { var d = folds(), open = !d.every(function (x) { return x.open; }); d.forEach(function (x) { x.open = open; }); foldWords(); });
    out.addEventListener('toggle', foldWords, true);

    /* the map: one market drawn large, or one small plate a market until one is chosen */
    function kept() { if (!f.at || !f.at.spot) return f.at; var p = ix && ix.spots[f.at.spot]; return p && p.area ? { area: p.area } : null; }   // for the way back: an area's name, never an address
    function choose(at) { f.at = at; draw(true); }
    function drawMap(found) {
      var m = f.market || (markets.length === 1 ? markets[0] : ''), body = $('tmBody'), many = function (n) { return n.toLocaleString('en-US') + ' ' + (f.kind === 'rental' ? 'rental' : 'sale') + (n === 1 ? '' : 's'); };
      try {
        if (!m) {
          if (map) { map.destroy(); map = null; }
          var here = markets.filter(function (k) { return found.some(function (r) { return r.market === k; }); }), phone = !!global.matchMedia && global.matchMedia('(max-width:720px)').matches, W, half;
          $('trMap').removeAttribute('data-shape'); W = body.clientWidth || 960; half = (W - 12) / 2;
          body.innerHTML = '<div class="tm-plates">' + here.map(function (k, i) {
            var t = M.tally(ix, found, k), n = found.filter(function (r) { return r.market === k; }).length, top = M.ranked(t.areas).slice(0, 2).map(function (a) { return a.split(',')[0]; });
            return '<button type="button" class="tm-plate" data-m="' + k + '">' + M.plate({ data: DATA, index: ix, market: k, rows: found, w: Math.round(here.length === 1 ? Math.min(W, 640) : here.length === 2 ? half : phone ? (i ? half : W) : i ? (W - 24) / 4 : (W - 24) / 2), h: phone ? 190 : 300 }) + '<span class="tm-cap"><b>' + esc(T.MARKETS[k]) + '</b><span>' + esc(many(n)) + (top.length ? '<br>' + 'Most in ' + esc(top.join(' and ')) : '') + '</span></span></button>';
          }).join('') + '</div>';
        } else {
          $('trMap').setAttribute('data-shape', DATA[m].turn ? 'wide' : 'tall');
          var o = { data: DATA, index: ix, market: m, name: T.MARKETS[m], rows: found, many: many, chosen: f.at, choose: choose };
          if (map) map.draw(o); else { body.innerHTML = '<div id="tmLive"></div>'; map = M.mount(body.firstChild, o); }
        }
        drawBar(found, m, many);
      } catch (e) { if (map) { try { map.destroy(); } catch (x) { /* it never finished */ } } ix = null; f.at = null; map = null; $('trMap').remove(); }   // the list works without the map
    }
    function drawBar(found, m, many) {
      var t = M.tally(ix, found, m), at = f.at, bar = $('tmBar'), areas = M.ranked(t.areas), focus = global.document.activeElement && global.document.activeElement.id, name = !at ? '' : at.off ? 'Not on the map' : at.area || (t.spots.filter(function (s) { return s.key === at.spot; })[0] || {}).address || 'One address';
      var spots = at && !at.off ? t.spots.filter(function (s) { return at.area ? s.area === at.area : s.key === at.spot; }) : [];
      var opts = function (list, was) { return list.map(function (x) { return '<option value="' + esc(x[0]) + '"' + (x[0] === was ? ' selected' : '') + '>' + esc(x[1]) + '</option>'; }).join(''); };
      bar.innerHTML = (m && markets.length > 1 ? '<button type="button" class="tm-off" id="tmAll"><i class="ph ph-arrow-left" aria-hidden="true"></i>All markets</button>' : '') + (m ? '<label class="tm-place" for="tmPlace"><span class="sr">Place</span><select class="inp" id="tmPlace"><option value="">Everywhere in ' + esc(T.MARKETS[m]) + '</option>' + opts(areas.map(function (a) { return [a, a + ' (' + t.areas[a] + ')']; }), at && (at.area || (spots[0] && spots[0].area))) + '</select></label>' : '') +
        (at && !at.area ? '<button type="button" class="tm-chip" id="tmClear"' + (at.off ? '' : ' data-raw') + '>' + esc(name) + '<i class="ph ph-x" aria-hidden="true"></i><span class="sr">Show every place again</span></button>' : '') +
        (t.off && !(at && at.off) ? '<button type="button" class="tm-off" id="tmOff">' + esc(t.off.toLocaleString('en-US')) + ' not on the map</button>' : '');
      if (focus && /^tm/.test(focus) && bar.querySelector('#' + focus)) bar.querySelector('#' + focus).focus();
      $('tmCredit').textContent = (!m || m === 'NYC' ? 'Map: NYC City Planning, US Census, OpenStreetMap contributors.' : 'Map: US Census.');
    }
    if (ix) {
      $('tmBody').addEventListener('click', function (e) {
        var b = e.target.closest('.tm-plate'); if (!b) return;
        $('trMarket').value = b.getAttribute('data-m'); $('trMarket').dispatchEvent(new Event('change'));
        var s = $('tmPlace'); if (s) s.focus({ preventScroll: true });
      });
      $('tmBar').addEventListener('change', function (e) { if (e.target.id === 'tmPlace') choose(e.target.value ? { area: e.target.value } : null); });
      $('tmBar').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return;
        if (b.id === 'tmAll') { $('trMarket').value = ''; $('trMarket').dispatchEvent(new Event('change')); var first = $('tmBody').querySelector('.tm-plate'); if (first) first.focus({ preventScroll: true }); return; }
        choose(b.id === 'tmOff' ? { off: true } : null); var s = $('tmPlace') || $('tmOff') || $('tmClear'); if (s) s.focus({ preventScroll: true }); });
    }
    $('trSearch').addEventListener('input', function () { f.q = this.value; if (f.q.trim()) f.at = null; draw(true); });   // a search looks everywhere, not only in the place chosen on the map
    $('trKind').addEventListener('change', function () { f.kind = this.value; draw(true); });
    $('trBy').addEventListener('change', function () { f.by = this.value; draw(true); });
    if ($('trMarket')) $('trMarket').addEventListener('change', function () {
      f.market = this.value; f.at = null;
      var by = $('trBy');   // no buildings in New Jersey or Florida
      by.innerHTML = can().map(function (o) { return '<option value="' + o[0] + '">' + o[1] + '</option>'; }).join('');
      if (!can().some(function (o) { return o[0] === f.by; })) f.by = 'year';
      by.value = f.by; draw(true);
    });
    $('trKind').value = f.kind; $('trBy').value = f.by; if ($('trMarket')) $('trMarket').value = f.market;
    draw(false);
    if (was.y) global.scrollTo(0, was.y);
    global.addEventListener('pagehide', function () {
      var open = []; out.querySelectorAll('details').forEach(function (d, i) { if (d.open) open.push(i); });
      try { global.history.replaceState(Object.assign({}, global.history.state, { track: { kind: f.kind, market: f.market, by: f.by, at: kept(), open: f.q.trim() ? null : open, y: f.q.trim() ? 0 : global.scrollY } }), ''); } catch (e) { /* the way back then opens fresh */ }
    });
  }
  /* where the addresses are. Any trouble here costs the map, never the page */
  function mapPoints() {
    if (!global.GVC_TRACK_MAP || !global.GVC_DEAL_MAP_DATA) return Promise.resolve(null);
    var late = new Promise(function (ok) { setTimeout(function () { ok(null); }, 6000); });
    return Promise.race([rest('/rpc/team_deal_points?limit=' + CAP), late]).then(function (p) { return Array.isArray(p) && p.length ? p : null; }, function () { return null; });
  }
  function track(host, S) {
    var full = S.can('readDeals'), mp = full ? global.GVC_DEAL_SHEET.marketPart(S) : '';   // an agent's own market narrows nothing here: the team's record is every market
    host.setAttribute('data-view', 'track');
    if (mp === null) {
      host.removeAttribute('aria-busy');
      host.innerHTML = '<div class="dl dl-screen" id="trMain">' + trackHead(full) + '<p class="dl-note" id="trEmpty">No closed deals for your markets.</p></div>' + printLine(TRACK_PRINT);
      return Promise.resolve({ view: 'track', rows: 0 });
    }
    global.GVC_SKEL.show(host, 'row', 8);
    var closings = function (page, had) {
      return rest((full ? '/deal_closings?select=' + TRACK + '&order=closed_on.desc.nullslast,id&limit=' : '/rpc/team_track_record?limit=') + CAP + (page ? '&offset=' + page * CAP : '') + mp).then(function (rows) {
        var all = had.concat(rows || []);
        return (rows || []).length < CAP || page + 1 >= PAGES ? { rows: all, partial: (rows || []).length >= CAP } : closings(page + 1, all);
      });
    };
    return Promise.all([closings(0, []), full ? rest('/buildings?select=id,label') : null, mapPoints(), full ? rest('/rpc/client_deals').then(function (l) { return Array.isArray(l) ? l : null; }, function () { return null; }) : null]).then(function (a) {
      var rows, labels = {};
      if (full) {
        rows = a[0].rows.filter(function (r) { return r && (S.markets === null || S.markets.indexOf(r.market) !== -1); });
        (a[1] || []).forEach(function (b) { labels[b.id] = b.label; });
      } else { var t = global.GVC_TRACK.team(a[0].rows); rows = t.rows; labels = t.labels; }
      host.removeAttribute('aria-busy');
      drawTrack(host, rows, labels, a[0].partial, full, a[2], a[3], S.preview);   // a[3]: none when it can't be read, and the lines are then the plain ones
      return { view: 'track', rows: rows.length };
    }).catch(function () {
      host.removeAttribute('aria-busy');
      host.innerHTML = failedHtml('The track record couldn\'t load.');
      host.querySelector('#dlRetry').addEventListener('click', function () { track(host, S); });
      return { view: 'failed' };
    });
  }

  /* ---------- the deal sheets' list ---------- */
  var BACK_TRACK = '<a class="ds-back" id="dlBack" href="./">Back to the track record</a>';
  // a sheet of a home that has several, by the number the team gave its tab
  function sheetWords(X, r) { var t = X.tabs[r.id]; return t ? 'Sheet ' + t : t === '' ? 'Sheet with no number' : ''; }
  function rowHtml(DS, r, X) {
    var soft = [sheetWords(X, r), DS.softLine(r, fmt, (X.sts || {})[r.id])].filter(Boolean).join(' \u00b7 ');
    return '<li data-id="' + esc(r.id) + '"><a class="dl-row" href="?id=' + encodeURIComponent(r.id) + '">' + raw('b', '', DS.title(r)) + (soft ? raw('small', '', soft) : '') + '</a></li>';
  }
  /* one home with several in-progress sheets: the home once, then a link to each, told apart by the number the team gave its tab */
  function homeHtml(DS, rows, X) {
    var r = rows[0], n = function (x) { return +X.tabs[x.id] || 0; };
    var word = function (x) { return sheetWords(X, x) || 'Deal sheet'; };
    var links = rows.slice().sort(function (a, b) { return n(a) - n(b); }).map(function (x, i, all) {
      var same = all.filter(function (y) { return word(y) === word(x); });   // two with one name are counted, so no two links read the same
      return '<a href="?id=' + encodeURIComponent(x.id) + '">' + word(x) + (same.length > 1 ? ' (' + (same.indexOf(x) + 1) + ' of ' + same.length + ')' : '') + '</a>';
    }).join('');
    return '<li data-id="' + esc(r.id) + '" class="dl-home"><div class="dl-row">' + raw('b', '', DS.title(r)) + raw('small', '', DS.softLine(r, fmt, (X.sts || {})[r.id])) + '</div><div class="dl-sheets">' + links + '</div></li>';
  }
  function yearHtml(DS, g, X, fold, open) {
    var items = '<ul>' + DS.homes(g.rows, X.sts, fmt).map(function (h) { return h.length > 1 ? homeHtml(DS, h, X) : rowHtml(DS, h[0], X); }).join('') + '</ul>';
    if (!fold) return '<section class="dl-year" data-year="' + esc(g.key) + '"><h2>' + esc(g.title) + '</h2>' + items + '</section>';
    return '<details class="dl-year" data-year="' + esc(g.key) + '"' + (open ? ' open' : '') + '><summary>' + esc(g.title + ' (' + g.rows.length + ')') + '</summary>' + items + '</details>';
  }
  var PLAIN = ['open', 'off', 'lost'];   // always open, and no fold
  function listHtml(DS, rows, X) {
    var groups = DS.groups(rows, X.sts), fold = rows.length > FOLD_AT, newest = true;
    return '<div class="dl dl-screen" id="dlMain">' + BACK_TRACK + '<header class="dl-head"><h1>Deal sheets</h1>' +
      '<label class="sr" for="dlSearch">Search an address</label>' +
      '<input class="inp dl-search" id="dlSearch" type="search" placeholder="Search an address" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">' +
      '</header>' +
      (rows.length >= CAP ? '<p class="dl-note" id="dlCap">Showing the newest 1,000.</p>' : '') +
      (groups.length ? groups.map(function (g) {
        // over 30 records each year folds (native details), the newest year open; the in-progress sheets are always open and are no fold
        if (PLAIN.indexOf(g.key) !== -1) return yearHtml(DS, g, X, false);
        var open = fold && newest && g.key !== 'none';
        if (open) newest = false;
        return yearHtml(DS, g, X, fold, open);
      }).join('') : '<p class="dl-note" id="dlEmpty">No deal records yet.</p>') +
      '<p class="dl-note" id="dlNoMatch" role="status" hidden>No deal at that address in the record.</p></div>' +
      printLine('Deal records are not printed from this list.');
  }
  function wireSearch(host, DS, rows) {
    var input = host.querySelector('#dlSearch'), miss = host.querySelector('#dlNoMatch');
    if (!input) return;
    var byId = {}; rows.forEach(function (r) { byId[r.id] = r; });
    var norm = global.GVC_ADDR && global.GVC_ADDR.normalize;
    var main = host.querySelector('#dlMain');
    input.addEventListener('input', function () {
      var q = input.value, any = false, flat = q.trim() !== '';
      main.classList.toggle('dl-flat', flat);   // while there is something typed the results are one flat list: no headings, no folds
      host.querySelectorAll('details.dl-year').forEach(function (d) {
        if (flat) { if (!d.hasAttribute('data-was')) d.setAttribute('data-was', d.open ? '1' : '0'); d.open = true; }
        else if (d.hasAttribute('data-was')) { d.open = d.getAttribute('data-was') === '1'; d.removeAttribute('data-was'); }
      });
      host.querySelectorAll('.dl-year').forEach(function (sec) {
        var shown = 0;
        sec.querySelectorAll('li').forEach(function (li) {
          var on = DS.matches(byId[li.getAttribute('data-id')], q, norm);
          li.hidden = !on; if (on) shown++;
        });
        sec.hidden = !shown; if (shown) any = true;
      });
      if (miss) miss.hidden = any || !rows.length;
    });
  }
  /* what the in-progress sheets' homes say now: { sts, tabs }. Any trouble costs the statuses, never the list */
  function statusNow(DS, rows, mp) {
    var mine = rows.filter(function (r) { return r.source === 'nyc-progress' && !DS.fellOn(r) && DS.isId(r.id); }), at = {}, X = { sts: null, tabs: {} };
    if (!mine.length) return Promise.resolve({ sts: {}, tabs: {} });
    mine.forEach(function (r) { if (r.place_id) (at[r.place_id] = at[r.place_id] || []).push(r.id); });
    var places = Object.keys(at), twins = [].concat.apply([], places.filter(function (p) { return at[p].length > 1; }).map(function (p) { return at[p]; }));
    var many = function (a) { return 'in.(' + a.map(encodeURIComponent).join(',') + ')'; };
    return Promise.all([
      places.length ? rest('/properties?select=place_id,side,kind,stage,stage_source,milestones&place_id=' + many(places) + mp) : [],
      rest('/deal_closings?select=deal_id,state,closed_on&deal_id=' + many(mine.map(function (r) { return r.id; })) + mp),
      twins.length ? rest('/deal_records?select=id,source_tab&id=' + many(twins) + mp).catch(function () { return []; }) : []
    ]).then(function (a) {
      X.sts = DS.statuses(rows, { listings: a[0] || [], closings: a[1] || [] });
      (a[2] || []).forEach(function (t) { X.tabs[t.id] = DS.tabNumber(t.source_tab); });
      return X;
    }, function () { return X; });
  }
  function list(host, S) {
    var DS = global.GVC_DEAL_SHEET, mp = DS.marketPart(S);
    host.setAttribute('data-view', 'list');
    if (mp === null) {   // an ops manager with no market: the empty state, and no read
      host.removeAttribute('aria-busy');
      host.innerHTML = '<div class="dl dl-screen" id="dlMain">' + BACK_TRACK + '<header class="dl-head"><h1>Deal sheets</h1></header><p class="dl-note" id="dlEmpty">No deal records for your markets.</p></div>' + printLine('Deal records are not printed from this list.');
      return Promise.resolve({ view: 'list', rows: 0 });
    }
    global.GVC_SKEL.show(host, 'row', 8);
    return rest('/deal_records?select=' + LIST + KEPT + '&source_tab=neq.TEMPLATE&order=closing_date.desc.nullslast&limit=' + CAP + mp).then(function (rows) {
      rows = (rows || []).filter(function (r) { return r && kept(r) && (S.markets === null || S.markets.indexOf(r.market) !== -1); }).slice(0, CAP);
      return statusNow(DS, rows, mp).then(function (X) {
        host.removeAttribute('aria-busy');
        host.innerHTML = listHtml(DS, rows, X);
        wireSearch(host, DS, rows);
        return { view: 'list', rows: rows.length };
      });
    }, function () {
      host.removeAttribute('aria-busy');
      host.innerHTML = failedHtml('The deal records couldn\'t load.');
      host.querySelector('#dlRetry').addEventListener('click', function () { list(host, S); });
      return { view: 'failed' };
    });
  }

  /* ---------- one deal ---------- */
  function missing(host) {
    host.removeAttribute('aria-busy');
    host.innerHTML = '<div class="card empty dl-screen" id="dsNone"><b>That deal is not in the record.</b><a class="link" href="?view=sheets">Back to the deal sheets</a></div>' + printLine('That deal is not in the record.');
    return { view: 'missing' };
  }

  /* The deal's lines and the terms are deal-sheet.js's headRows and termRows: the screen and the printed sheet share one set of rules */

  function personHtml(DS, p) {
    var lines = DS.contacts(p).map(function (c) {
      return '<li><span class="ds-k">' + esc(c.label) + '</span>' + (c.href ? '<a href="' + esc(c.href) + '" data-raw>' + esc(c.value) + '</a>' : raw('span', 'ds-v', c.value)) + '</li>';
    });
    var name = has(p.name) ? raw('span', '', String(p.name).trim()) : '';
    var ours = p.ours ? (name ? ' ' : '') + '<span class="ds-ours">GVC</span>' : '';
    return '<div class="ds-person">' + (name || ours ? '<p class="ds-name">' + name + ours + '</p>' : '') +
      (has(p.firm) ? raw('p', 'ds-firm', String(p.firm).trim()) : '') +
      (has(p.address) ? raw('p', 'ds-addr', String(p.address).trim()) : '') +
      (lines.length ? '<ul class="ds-lines">' + lines.join('') + '</ul>' : '') + '</div>';
  }
  function roleHtml(DS, r) {
    return '<div class="ds-role" data-role="' + esc(r.role) + '"><h4>' + esc(r.label) + '</h4>' + r.people.map(function (p) { return personHtml(DS, p); }).join('') + '</div>';
  }
  /* People, by side when the record says which side we were on (the grouping is deal-sheet.js's, from the record's side alone) */
  function peopleHtml(DS, people, side) {
    var body = DS.peopleGroups(people, side).map(function (g) {
      var roles = g.roles.map(function (r) { return roleHtml(DS, r); }).join('');
      return g.title ? '<div class="ds-grp" data-group="' + esc(g.key) + '"><h3>' + esc(g.title) + '</h3>' + roles + '</div>' : roles;
    }).join('');
    return body ? '<section class="ds-sec ds-people" id="dsPeople"><h2>People</h2>' + body + '</section>' : '';
  }

  /* a deal that fell through says so, with the way back, while its tab still holds it. A record set aside has none: with the mark off no page would show it */
  function fellHtml(DS, d, preview) {
    if (!DS.fellOn(d)) return '';
    return '<div class="ds-fell" id="dsFell"><p>' + esc(DS.dateWords(d, fmt)) + '</p>' + (d.gone_at ? '' : '<button class="lnk" type="button" id="dsBackOn"' + (preview ? ' disabled' : '') + '>Put it back in progress</button>' +
      (preview ? '<span>Preview only</span>' : '') + '<p class="ds-fell-msg" id="dsFellMsg" role="status"></p>') + '</div>';
  }
  function wireFell(host, again) {
    var b = host.querySelector('#dsBackOn'), msg = host.querySelector('#dsFellMsg');
    if (!b || b.disabled) return;
    b.addEventListener('click', function () {
      b.disabled = true; msg.textContent = '';
      global.GVC_PROPS.call('/rest/v1/rpc/deal_back', { method: 'POST', body: JSON.stringify({ p_id: b.closest('[data-deal]').getAttribute('data-deal') }) })
        .then(again, function () { b.disabled = false; msg.textContent = FELL_NO; b.focus(); });
    });
  }

  /* an iPhone or iPad: its print screen has a share button and no "Save as PDF" */
  function onApple() { return !!(global.CSS && global.CSS.supports && global.CSS.supports('-webkit-touch-callout', 'none')); }

  function dealHtml(DS, d, people, from, preview) {
    var t = d.terms && typeof d.terms === 'object' ? d.terms : {};
    var named = has(d.address);   // the building's name is the title when there is no address: it is not said twice
    var building = has(d.property_name) ? String(d.property_name).trim() : has(t.propertyName) ? String(t.propertyName).trim() : '';
    var sub = [named ? building : '', DS.kindWords(d.kind), DS.sideWords(d.side)].filter(Boolean).join(' \u00b7 ');
    var w = writers(), head = DS.headRows(d, w), terms = DS.termRows(d, w), ppl = peopleHtml(DS, people, d.side);
    var source = DS.sourceWords(d), fixed = d.corrected_at ? 'Corrected by Matt' : '';
    var title = DS.title(has(d.address) || has(d.property_name) ? d : Object.assign({}, d, { property_name: building }));
    return '<article class="ds dl-screen" id="dsMain" data-deal="' + esc(d.id) + '"><a class="ds-back" id="dsBack" href="' + (from === 'record' ? './">Back to the track record' : '?view=sheets">Back to the deal sheets') + '</a>' +
      '<header class="ds-head"><div class="ds-headline">' + raw('h1', '', title) + (sub ? raw('p', 'ds-sub', sub) : '') + fellHtml(DS, d, preview) + '</div>' +
        (d.fell_at ? '' : '<div class="ds-print"><button class="b" type="button" id="dsPrint">Print the transaction sheet</button>' +
        '<p class="ds-hint">' + (onApple() ? 'To send it, tap the share button on the print screen.' : 'Choose Save as PDF to send it.') + '</p></div>') + '</header>' +
      (head.length ? '<section class="ds-sec ds-deal" id="dsDeal"><h2>The deal</h2><dl>' + head.map(function (x) { return '<div class="ds-fact" data-term="' + esc(x[0]) + '"><dt>' + esc(x[1]) + '</dt>' + raw('dd', '', x[2]) + '</div>'; }).join('') + '</dl></section>' : '') +
      (ppl || terms.length ? '<div class="ds-cols">' + ppl +
        (terms.length ? '<section class="ds-sec ds-terms" id="dsTerms"><h2>Terms and dates</h2><dl>' + terms.map(function (x) { return '<div class="ds-row" data-term="' + esc(x[0]) + '"><dt>' + esc(x[1]) + '</dt>' + raw('dd', '', x[2]) + '</div>'; }).join('') + '</dl></section>' : '') + '</div>' : '') +
      (source || fixed ? '<p class="ds-from" id="dsFrom" data-raw>' + esc([source, fixed].filter(Boolean).join('. ') + '.') + '</p>' : '') +
      '</article>' + sheetHtml(DS.sheetForPrint(d, people, w));
  }

  /* ---------- the printed transaction sheet: drawn hidden with the deal, shown only in print ---------- */
  function sheetPerson(p) {
    return '<div class="ts-person' + (p.small ? ' ts-under' : '') + '">' + (p.small ? '<p class="ts-small">' + esc(p.small) + '</p>' : '') + raw('p', 'ts-name', p.name) +
      (p.firm ? raw('p', 'ts-firm', p.firm) : '') + (p.address ? raw('p', 'ts-addr', p.address) : '') +
      (p.lines.length ? '<dl class="ts-lines">' + p.lines.map(function (c) { return '<div><dt>' + esc(c.label) + '</dt>' + raw('dd', '', c.value) + '</div>'; }).join('') + '</dl>' : '') + '</div>';
  }
  function sheetCell(c) {
    return '<div class="ts-cell" data-role="' + esc(c.role) + '"><h4>' + esc(c.label) + '</h4>' +
      (c.people.length ? c.people.map(sheetPerson).join('') : '<p class="ts-none">None listed</p>') + '</div>';
  }
  function sheetHtml(sheet) {
    return '<div class="dl-print"><div class="ts" id="tsSheet" data-fit="' + esc(sheet.fit) + '">' +
      '<header class="ts-head"><div class="ts-what"><p class="ts-label">' + esc(sheet.label) + '</p>' + raw('p', 'ts-title', sheet.title) + (sheet.sub ? raw('p', 'ts-sub', sheet.sub) : '') + '</div>' +
      '<p class="ts-team"><b>' + esc(sheet.team[0]) + '</b>' + esc(sheet.team[1]) + '</p></header>' +
      '<section class="ts-sec" id="tsParties"><h3>The parties</h3>' + sheet.pairs.map(function (pr) { return '<div class="ts-pair">' + pr.map(sheetCell).join('') + '</div>'; }).join('') + '</section>' +
      (sheet.head.length || sheet.deal.length ? '<section class="ts-sec" id="tsDeal"><h3>The deal</h3>' +
        (sheet.head.length ? '<dl class="ts-strip">' + sheet.head.map(function (x) { return '<div class="ts-fig" data-term="' + esc(x[0]) + '"><dt>' + esc(x[1]) + '</dt>' + raw('dd', '', x[2]) + '</div>'; }).join('') + '</dl>' : '') +
        (sheet.deal.length ? '<dl class="ts-deal">' + sheet.deal.map(function (x) { return '<div class="ts-row" data-term="' + esc(x[0]) + '"><dt>' + esc(x[1]) + '</dt>' + raw('dd', '', x[2]) + '</div>'; }).join('') + '</dl>' : '') + '</section>' : '') +
      '<footer class="ts-foot"><span>' + esc(sheet.foot) + '</span><span>Printed <span id="tsDate">' + esc(today()) + '</span></span></footer></div></div>';
  }
  /* the day of printing, New York's day on every device: written at the draw, on the button and on every print (Ctrl P, a page left open overnight) */
  function today() { return fmt(global.GVC_MARKETS.nyDay()); }
  function stamp() { var el = global.document && global.document.getElementById('tsDate'); if (el) el.textContent = today(); }
  if (global.addEventListener) global.addEventListener('beforeprint', stamp);
  /* the sheet's faces are not on the screen page, so they are asked for at the draw: a first print never falls back to another face */
  var FACES = ['400 12px "Playfair Display"', '400 12px "Raleway"', '500 12px "Raleway"', '700 12px "Raleway"', '700 12px "Nunito Sans"', '800 12px "Nunito Sans"'];
  function wirePrint(host) {
    var btn = host.querySelector('#dsPrint');
    if (!btn) return;
    btn.addEventListener('click', function () { stamp(); global.print(); });
    if (global.document.fonts && global.document.fonts.load) FACES.forEach(function (f) { global.document.fonts.load(f).catch(function () {}); });
  }

  /* opened from the track record a moment ago: the page's own link goes back to that same entry, so the grouping, the open folds and the
     place are as they were left. Opened any other way (a copied link), it is a plain link */
  function wireBack(host) {
    var a = host.querySelector('#dsBack'), came = null;
    try { came = new URL(global.document.referrer); } catch (e) { return; }
    if (!a || came.origin + came.pathname !== global.location.origin + global.location.pathname || came.search || global.history.length < 2) return;
    a.addEventListener('click', function (e) { if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; e.preventDefault(); global.history.back(); });
  }

  function deal(host, S, id, from) {
    var DS = global.GVC_DEAL_SHEET, mp = DS.marketPart(S);
    host.setAttribute('data-view', 'deal');
    if (!DS.isId(id) || mp === null) return Promise.resolve(missing(host));   // checked before any request
    global.GVC_SKEL.show(host, 'line', 8);
    var failed = function () {
      host.removeAttribute('aria-busy');
      host.innerHTML = failedHtml('That deal couldn\'t load.');
      host.querySelector('#dlRetry').addEventListener('click', function () { deal(host, S, id, from); });
      return { view: 'failed' };
    };
    return rest('/deal_records?id=eq.' + encodeURIComponent(id) + KEPT + '&select=' + DEAL + mp).then(function (rows) {
      var d = (rows || []).filter(function (r) { return r && String(r.id).toLowerCase() === id.toLowerCase() && kept(r) && (S.markets === null || S.markets.indexOf(r.market) !== -1); })[0];
      if (!d) return missing(host);
      // the people are asked for only once the record itself came back for this person
      return rest('/deal_parties?deal_id=eq.' + encodeURIComponent(id) + '&order=position&limit=100&select=' + PEOPLE).then(function (people) {
        host.removeAttribute('aria-busy');
        host.innerHTML = dealHtml(DS, d, people || [], from, S.preview);
        wirePrint(host);
        wireFell(host, function () { return deal(host, S, id, from).then(function () { var h = host.querySelector('#dsMain h1, #dsNone b'); if (h) { h.setAttribute('tabindex', '-1'); h.focus(); } }); });
        if (from === 'record') wireBack(host);
        return { view: 'deal' };
      }, failed);
    }, failed);
  }

  /* the deal sheets and one deal, for a person who has the track record alone: a plain line, and no request */
  function notHere(host) {
    host.removeAttribute('aria-busy'); host.setAttribute('data-view', 'closed');
    host.innerHTML = '<div class="card empty dl-screen" id="dsClosed"><b>Deal sheets are open to admins and ops managers.</b><a class="link" href="./">Back to the track record</a></div>' + printLine('Deal sheets are open to admins and ops managers.');
    return Promise.resolve({ view: 'closed' });
  }

  function mount(host, id, view, from) {
    return gate().then(function (S) {
      if (!S) { host.removeAttribute('data-view'); host.innerHTML = ''; return { view: 'none' }; }
      var one = id !== null && id !== undefined;
      if (S.failed !== undefined) {
        host.removeAttribute('data-view'); host.removeAttribute('aria-busy');
        host.innerHTML = failedHtml(one ? 'That deal couldn\'t load.' : view === 'sheets' ? 'The deal records couldn\'t load.' : 'The track record couldn\'t load.', S.failed);
        // signed out: a reload brings the page's own sign-in
        host.querySelector('#dlRetry').addEventListener('click', function () { if (S.signIn) global.location.reload(); else mount(host, id, view, from); });
        return { view: 'failed' };
      }
      if (!S.can('readDeals')) return one || view === 'sheets' ? notHere(host) : track(host, S);
      if (one) return deal(host, S, String(id), from);
      return view === 'sheets' ? list(host, S) : track(host, S);
    });
  }

  global.GVC_DEALS = { mount: mount, TRACK: TRACK, LIST: LIST, DEAL: DEAL, PEOPLE: PEOPLE, CAP: CAP };
})(typeof window !== 'undefined' ? window : globalThis);
