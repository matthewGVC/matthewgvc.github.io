/* ============================================================
   THE DEAL SHEET ON SCREEN (workspace/deals/, stage R5 second half): the team's past deals, found by address, and one
   deal laid out the way the paper deal sheet is. Read-only. A record, not a CRM: no people directory, no search by
   name, no totals, no export.

     GVC_DEALS.mount(host, id)   id null: the list. Any other id: that one deal.
                                 Resolves with what it drew: { view: 'none' | 'list' | 'deal' | 'missing' | 'failed', ... }

   THE GATE COMES BEFORE EVERY READ. The page asks who is here (the owner's View as included) and then asks
   GVC_SEES whether that person can readDeals and may open the `deals` page: the owner, an admin and an ops manager.
   For anyone else, for no role, an unknown role, or a check that failed, nothing is drawn and no request is made
   (the shell says the page isn't theirs). An ops manager's reads carry their own markets, so another market's rows
   never reach their browser; one with no market gets the empty state and no read.

   What is read, and nothing more:
     the list   deal_records, the twelve light columns in LIST below: no price, no terms, no person. Newest 1,000.
     one deal   that record (DEAL below), and only when it came back, its deal_parties (PEOPLE below).
   The id in the address must be shaped like a uuid or nothing is read.

   Everything that came from a deal sheet (addresses, names, firms, terms) is escaped and sits in an element marked
   data-raw, so the workspace's word swaps never rewrite it. Nothing from these tables is put in localStorage,
   sessionStorage or the Ctrl K search, and no script sets the tab's title (an address must not land in browser
   history). The words are assets/js/deal-sheet.js.

   PRINT. One thing prints, from one deal's page: the transaction sheet the team sends a deal's attorneys, one US Letter
   page (GVC_DEAL_SHEET.sheetForPrint decides every line on it; names print nowhere else). It is drawn into a hidden
   block in the same pass as the deal, from the record and people just read, so the button makes no request: it calls
   window.print() and nothing more. The workspace keeps no copy and no log of a print. The list and the not-found state
   print one plain line each.
   Needs: property-library.js, who-sees.js, workspace-data.js, address-aliases.js, skeleton.js, deal-sheet.js.
   ============================================================ */
(function (global) {
  'use strict';

  var CAP = 1000;
  var FOLD_AT = 30;
  var LIST = 'id,source,market,side,address,unit,property_name,kind,closing_date,contract_date,place_id,gone_at';
  var DEAL = 'id,source,source_tab,market,side,address,unit,property_name,kind,sale_price,shares,closing_date,contract_date,terms,place_id,corrected_at';
  var PEOPLE = 'role,position,name,firm,address,office,cell,home,fax,phone,email,ours';

  var esc = function (s) { return global.GVC_ESC ? global.GVC_ESC(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  function rest(path) { return global.GVC_PROPS.call('/rest/v1' + path); }
  function fmt(d) { return global.GVC_WS.fmtDayYear(d); }
  function raw(tag, cls, text) { return '<' + tag + (cls ? ' class="' + cls + '"' : '') + ' data-raw>' + esc(text) + '</' + tag + '>'; }
  function has(v) { return v !== null && v !== undefined && String(v).trim() !== ''; }

  /* who is here, and may they read: resolves with their GVC_SEES answer, or null (nothing drawn, nothing read) */
  function gate() {
    return global.GVC_PROPS.whoAmI().then(function (me) {
      if (!me || me.checkFailed || !me.role || !global.GVC_SEES) return null;
      var S = global.GVC_SEES.of(me);
      return S.can('readDeals') && S.pageAllowed('deals') ? S : null;
    }, function () { return null; });
  }

  function printLine(text) { return '<p class="dl-print">' + esc(text) + '</p>'; }
  function writers() { return { money: global.GVC_WS.money, date: fmt }; }
  function failedHtml(what) {
    return '<div class="card empty dl-screen" id="dlFailed" role="alert"><b>' + esc(what) + '</b>Check your connection, then try again.<div><button class="b" type="button" id="dlRetry">Try again</button></div></div>';
  }

  /* ---------- the list ---------- */
  function rowHtml(DS, r) {
    var soft = DS.softLine(r, fmt);
    return '<li><a class="dl-row" href="?id=' + encodeURIComponent(r.id) + '">' + raw('b', '', DS.title(r)) + (soft ? raw('small', '', soft) : '') + '</a></li>';
  }
  function yearHtml(DS, g, fold, open) {
    var items = '<ul>' + g.rows.map(function (r) { return rowHtml(DS, r); }).join('') + '</ul>';
    if (!fold) return '<section class="dl-year" data-year="' + esc(g.key) + '"><h2>' + esc(g.title) + '</h2>' + items + '</section>';
    return '<details class="dl-year" data-year="' + esc(g.key) + '"' + (open ? ' open' : '') + '><summary>' + esc(g.title + ' (' + g.rows.length + ')') + '</summary>' + items + '</details>';
  }
  function listHtml(DS, rows) {
    var groups = DS.groups(rows), fold = rows.length > FOLD_AT, newest = true;
    return '<div class="dl dl-screen" id="dlMain"><header class="dl-head"><h1>Deal records</h1>' +
      '<label class="sr" for="dlSearch">Search an address</label>' +
      '<input class="inp dl-search" id="dlSearch" type="search" placeholder="Search an address" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">' +
      '</header>' +
      (rows.length >= CAP ? '<p class="dl-note" id="dlCap">Showing the newest 1,000.</p>' : '') +
      (groups.length ? groups.map(function (g) {
        // over 30 records each year folds (native details), the newest year open; In progress is always open and is no fold
        if (g.key === 'open') return yearHtml(DS, g, false);
        var open = fold && newest && g.key !== 'none';
        if (open) newest = false;
        return yearHtml(DS, g, fold, open);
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
          var id = decodeURIComponent((li.firstChild.getAttribute('href') || '').slice(4));
          var on = DS.matches(byId[id], q, norm);
          li.hidden = !on; if (on) shown++;
        });
        sec.hidden = !shown; if (shown) any = true;
      });
      if (miss) miss.hidden = any || !rows.length;
    });
  }
  function list(host, S) {
    var DS = global.GVC_DEAL_SHEET, mp = DS.marketPart(S);
    host.setAttribute('data-view', 'list');
    if (mp === null) {   // an ops manager with no market: the empty state, and no read
      host.removeAttribute('aria-busy');
      host.innerHTML = '<div class="dl dl-screen" id="dlMain"><header class="dl-head"><h1>Deal records</h1></header><p class="dl-note" id="dlEmpty">No deal records for your markets.</p></div>' + printLine('Deal records are not printed from this list.');
      return Promise.resolve({ view: 'list', rows: 0 });
    }
    global.GVC_SKEL.show(host, 'row', 8);
    return rest('/deal_records?select=' + LIST + '&gone_at=is.null&order=closing_date.desc.nullslast&limit=' + CAP + mp).then(function (rows) {
      rows = (rows || []).filter(function (r) { return r && !r.gone_at && (S.markets === null || S.markets.indexOf(r.market) !== -1); }).slice(0, CAP);
      host.removeAttribute('aria-busy');
      host.innerHTML = listHtml(DS, rows);
      wireSearch(host, DS, rows);
      return { view: 'list', rows: rows.length };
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
    host.innerHTML = '<div class="card empty dl-screen" id="dsNone"><b>That deal is not in the record.</b><a class="link" href="./">Back to deal records</a></div>' + printLine('That deal is not in the record.');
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

  function dealHtml(DS, d, people) {
    var t = d.terms && typeof d.terms === 'object' ? d.terms : {};
    var named = has(d.address);   // the building's name is the title when there is no address: it is not said twice
    var building = has(d.property_name) ? String(d.property_name).trim() : has(t.propertyName) ? String(t.propertyName).trim() : '';
    var sub = [named ? building : '', DS.kindWords(d.kind), DS.sideWords(d.side)].filter(Boolean).join(' \u00b7 ');
    var w = writers(), head = DS.headRows(d, w), terms = DS.termRows(d, w), ppl = peopleHtml(DS, people, d.side);
    var from = DS.sourceWords(d), fixed = d.corrected_at ? 'Corrected by Matt' : '';
    var title = DS.title(has(d.address) || has(d.property_name) ? d : Object.assign({}, d, { property_name: building }));
    return '<article class="ds dl-screen" id="dsMain"><a class="ds-back" id="dsBack" href="./">Back to deal records</a>' +
      '<header class="ds-head"><div class="ds-headline">' + raw('h1', '', title) + (sub ? raw('p', 'ds-sub', sub) : '') + '</div>' +
        '<div class="ds-print"><button class="b" type="button" id="dsPrint">Print the transaction sheet</button>' +
        '<p class="ds-hint">Choose Save as PDF to send it. Set Margins to None.</p></div></header>' +
      (head.length ? '<section class="ds-sec ds-deal" id="dsDeal"><h2>The deal</h2><dl>' + head.map(function (x) { return '<div class="ds-fact" data-term="' + esc(x[0]) + '"><dt>' + esc(x[1]) + '</dt>' + raw('dd', '', x[2]) + '</div>'; }).join('') + '</dl></section>' : '') +
      (ppl || terms.length ? '<div class="ds-cols">' + ppl +
        (terms.length ? '<section class="ds-sec ds-terms" id="dsTerms"><h2>Terms and dates</h2><dl>' + terms.map(function (x) { return '<div class="ds-row" data-term="' + esc(x[0]) + '"><dt>' + esc(x[1]) + '</dt>' + raw('dd', '', x[2]) + '</div>'; }).join('') + '</dl></section>' : '') + '</div>' : '') +
      (from || fixed ? '<p class="ds-from" id="dsFrom" data-raw>' + esc([from, fixed].filter(Boolean).join('. ') + '.') + '</p>' : '') +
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
  /* the day of printing, by the person's own clock: written at the draw, on the button and on every print (Ctrl P, a page left open overnight) */
  function today() { var n = new Date(); return fmt(n.getFullYear() + '-' + ('0' + (n.getMonth() + 1)).slice(-2) + '-' + ('0' + n.getDate()).slice(-2)); }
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

  function deal(host, S, id) {
    var DS = global.GVC_DEAL_SHEET, mp = DS.marketPart(S);
    host.setAttribute('data-view', 'deal');
    if (!DS.isId(id) || mp === null) return Promise.resolve(missing(host));   // checked before any request
    global.GVC_SKEL.show(host, 'line', 8);
    var failed = function () {
      host.removeAttribute('aria-busy');
      host.innerHTML = failedHtml('That deal couldn\'t load.');
      host.querySelector('#dlRetry').addEventListener('click', function () { deal(host, S, id); });
      return { view: 'failed' };
    };
    return rest('/deal_records?id=eq.' + encodeURIComponent(id) + '&gone_at=is.null&select=' + DEAL + mp).then(function (rows) {
      var d = (rows || []).filter(function (r) { return r && String(r.id).toLowerCase() === id.toLowerCase() && !r.gone_at && (S.markets === null || S.markets.indexOf(r.market) !== -1); })[0];
      if (!d) return missing(host);
      // the people are asked for only once the record itself came back for this person
      return rest('/deal_parties?deal_id=eq.' + encodeURIComponent(id) + '&order=position&limit=100&select=' + PEOPLE).then(function (people) {
        host.removeAttribute('aria-busy');
        host.innerHTML = dealHtml(DS, d, people || []);
        wirePrint(host);
        return { view: 'deal' };
      }, failed);
    }, failed);
  }

  function mount(host, id) {
    return gate().then(function (S) {
      if (!S) { host.removeAttribute('data-view'); host.innerHTML = ''; return { view: 'none' }; }
      return id === null || id === undefined ? list(host, S) : deal(host, S, String(id));
    });
  }

  global.GVC_DEALS = { mount: mount, LIST: LIST, DEAL: DEAL, PEOPLE: PEOPLE, CAP: CAP };
})(typeof window !== 'undefined' ? window : globalThis);
