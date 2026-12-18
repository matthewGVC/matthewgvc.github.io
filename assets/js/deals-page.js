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
   sessionStorage or the Ctrl K search, no script sets the tab's title (an address must not land in browser
   history), and the page prints one line saying it is not printed. The words are assets/js/deal-sheet.js.
   Needs: property-library.js, who-sees.js, workspace-data.js, address-aliases.js, skeleton.js, deal-sheet.js.
   ============================================================ */
(function (global) {
  'use strict';

  var CAP = 1000;
  var LIST = 'id,source,market,side,address,unit,property_name,kind,closing_date,contract_date,place_id,gone_at';
  var DEAL = 'id,source,source_tab,market,side,address,unit,property_name,kind,sale_price,shares,closing_date,contract_date,terms,place_id,corrected_at';
  var PEOPLE = 'role,position,name,firm,address,office,cell,home,fax,phone,email,ours';
  var NUMBERS = [['office', 'Office'], ['cell', 'Cell'], ['home', 'Home'], ['phone', 'Phone']];
  var MARKET = /^[A-Z]{2,4}$/;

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

  /* the market part of a read: '' for a person who sees every state, null for one who sees none (no read at all) */
  function marketPart(S) {
    if (S.markets === null) return '';
    var list = (S.markets || []).filter(function (m) { return MARKET.test(m); });
    return list.length ? '&market=in.(' + list.join(',') + ')' : null;
  }

  function printLine(text) { return '<p class="dl-print">' + esc(text) + '</p>'; }
  function failedHtml(what) {
    return '<div class="card empty dl-screen" id="dlFailed" role="alert"><b>' + esc(what) + '</b>Check your connection, then try again.<div><button class="b" type="button" id="dlRetry">Try again</button></div></div>';
  }

  /* ---------- the list ---------- */
  function rowHtml(DS, r) {
    return '<li><a class="dl-row" href="?id=' + encodeURIComponent(r.id) + '">' + raw('b', '', DS.title(r)) + raw('small', '', DS.softLine(r, fmt)) + '</a></li>';
  }
  function listHtml(DS, rows) {
    var groups = DS.groups(rows);
    return '<div class="dl dl-screen" id="dlMain"><header class="dl-head"><h1>Deal records</h1>' +
      '<label class="sr" for="dlSearch">Search an address</label>' +
      '<input class="inp dl-search" id="dlSearch" type="search" placeholder="Search an address" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">' +
      '</header>' +
      (rows.length >= CAP ? '<p class="dl-note" id="dlCap">Showing the newest 1,000.</p>' : '') +
      (groups.length ? groups.map(function (g) {
        return '<section class="dl-year" data-year="' + esc(g.key) + '"><h2>' + esc(g.title) + '</h2><ul>' + g.rows.map(function (r) { return rowHtml(DS, r); }).join('') + '</ul></section>';
      }).join('') : '<p class="dl-note" id="dlEmpty">No deal records yet.</p>') +
      '<p class="dl-note" id="dlNoMatch" role="status" hidden>No deal at that address in the record.</p></div>' +
      printLine('Deal records are not printed from this list.');
  }
  function wireSearch(host, DS, rows) {
    var input = host.querySelector('#dlSearch'), miss = host.querySelector('#dlNoMatch');
    if (!input) return;
    var byId = {}; rows.forEach(function (r) { byId[r.id] = r; });
    var norm = global.GVC_ADDR && global.GVC_ADDR.normalize;
    input.addEventListener('input', function () {
      var q = input.value, any = false;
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
    var DS = global.GVC_DEAL_SHEET, mp = marketPart(S);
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
    host.innerHTML = '<div class="card empty dl-screen" id="dsNone"><b>That deal is not in the record.</b><a class="link" href="./">Back to deal records</a></div>' + printLine('The transaction sheet is not printed from here yet.');
    return { view: 'missing' };
  }

  function pair(label, value) { return '<div class="ds-row"><dt>' + esc(label) + '</dt>' + raw('dd', '', value) + '</div>'; }

  /* The deal: each line from its own column; when the column is empty, the sheet's own words for it, as written */
  function headRows(DS, d) {
    var W = global.GVC_WS, t = d.terms && typeof d.terms === 'object' ? d.terms : {}, label = {};
    DS.TERMS.forEach(function (x) { label[x[0]] = x[1]; });
    var term = function (k) { return Object.prototype.hasOwnProperty.call(t, k) && has(t[k]) ? String(t[k]).trim() : ''; };
    var out = [];
    var price = has(d.sale_price) && !isNaN(d.sale_price) ? W.money(d.sale_price) : term('salePrice');
    var shares = has(d.shares) && !isNaN(d.shares) ? Number(d.shares).toLocaleString('en-US') : term('shares');
    var signed = d.contract_date ? fmt(d.contract_date) : term('signedContract');
    var closing = d.closing_date ? fmt(d.closing_date) : term('closingDate');
    if (price) out.push(['salePrice', label.salePrice, price]);
    if (shares) out.push(['shares', label.shares, shares]);
    if (signed) out.push(['signedContract', label.signedContract, signed]);
    if (closing) out.push(['closingDate', label.closingDate, closing]);
    return out;
  }
  /* Terms and dates: every other kept term, in the table's order; a key the table does not know is not drawn */
  function termRows(DS, d) {
    var W = global.GVC_WS, t = d.terms && typeof d.terms === 'object' ? d.terms : {};
    var writers = { money: W.money, date: fmt };
    return DS.TERMS.filter(function (x) { return x[2] !== 'head' && Object.prototype.hasOwnProperty.call(t, x[0]); }).map(function (x) {
      return [x[0], x[1], DS.termText(x[0], t[x[0]], writers)];
    }).filter(function (x) { return x[2]; });
  }

  function personHtml(DS, p) {
    var lines = [];
    NUMBERS.forEach(function (n) {
      if (!has(p[n[0]])) return;
      var href = DS.tel(p[n[0]]);
      lines.push('<li><span class="ds-k">' + n[1] + '</span>' + (href ? '<a href="' + esc(href) + '" data-raw>' + esc(String(p[n[0]]).trim()) + '</a>' : raw('span', 'ds-v', String(p[n[0]]).trim())) + '</li>');
    });
    if (has(p.fax)) lines.push('<li><span class="ds-k">Fax</span>' + raw('span', 'ds-v', String(p.fax).trim()) + '</li>');   // a fax number is never a link
    if (has(p.email)) {
      var m = DS.mail(p.email);
      lines.push('<li><span class="ds-k">Email</span>' + (m ? '<a href="' + esc(m) + '" data-raw>' + esc(String(p.email).trim()) + '</a>' : raw('span', 'ds-v', String(p.email).trim())) + '</li>');
    }
    var name = has(p.name) ? raw('span', '', String(p.name).trim()) : '';
    var ours = p.ours ? (name ? ' ' : '') + '<span class="ds-ours">GVC</span>' : '';
    return '<div class="ds-person">' + (name || ours ? '<p class="ds-name">' + name + ours + '</p>' : '') +
      (has(p.firm) ? raw('p', 'ds-firm', String(p.firm).trim()) : '') +
      (has(p.address) ? raw('p', 'ds-addr', String(p.address).trim()) : '') +
      (lines.length ? '<ul class="ds-lines">' + lines.join('') + '</ul>' : '') + '</div>';
  }
  function peopleHtml(DS, people) {
    var blocks = DS.ROLES.map(function (r) {
      var mine = people.filter(function (p) { return p && p.role === r[0]; }).sort(function (a, b) { return (+a.position || 0) - (+b.position || 0); });
      mine = mine.filter(function (p) { return p.ours || ['name', 'firm', 'address', 'office', 'cell', 'home', 'fax', 'phone', 'email'].some(function (f) { return has(p[f]); }); });
      if (!mine.length) return '';
      return '<div class="ds-role" data-role="' + esc(r[0]) + '"><h3>' + esc(mine.length > 1 ? r[2] : r[1]) + '</h3>' + mine.map(function (p) { return personHtml(DS, p); }).join('') + '</div>';
    }).join('');
    return blocks ? '<section class="ds-sec" id="dsPeople"><h2>People</h2><div class="ds-roles">' + blocks + '</div></section>' : '';
  }

  function dealHtml(DS, d, people) {
    var t = d.terms && typeof d.terms === 'object' ? d.terms : {};
    var named = has(d.address);   // the building's name is the title when there is no address: it is not said twice
    var building = has(d.property_name) ? String(d.property_name).trim() : has(t.propertyName) ? String(t.propertyName).trim() : '';
    var sub = [named ? building : '', DS.kindWords(d.kind), DS.sideWords(d.side)].filter(Boolean).join(' \u00b7 ');
    var head = headRows(DS, d), terms = termRows(DS, d);
    var from = DS.sourceWords(d), fixed = d.corrected_at ? 'Corrected by Matt' : '';
    var title = DS.title(has(d.address) || has(d.property_name) ? d : Object.assign({}, d, { property_name: building }));
    return '<article class="ds dl-screen" id="dsMain"><a class="ds-back" id="dsBack" href="./">Back to deal records</a>' +
      '<header class="ds-head">' + raw('h1', '', title) + (sub ? raw('p', 'ds-sub', sub) : '') + '</header>' +
      (head.length ? '<section class="ds-sec ds-deal" id="dsDeal"><h2>The deal</h2><dl>' + head.map(function (x) { return '<div class="ds-fact" data-term="' + esc(x[0]) + '"><dt>' + esc(x[1]) + '</dt>' + raw('dd', '', x[2]) + '</div>'; }).join('') + '</dl></section>' : '') +
      (terms.length ? '<section class="ds-sec" id="dsTerms"><h2>Terms and dates</h2><dl>' + terms.map(function (x) { return '<div class="ds-row" data-term="' + esc(x[0]) + '"><dt>' + esc(x[1]) + '</dt>' + raw('dd', '', x[2]) + '</div>'; }).join('') + '</dl></section>' : '') +
      peopleHtml(DS, people) +
      (from || fixed ? '<p class="ds-from" id="dsFrom" data-raw>' + esc([from, fixed].filter(Boolean).join('. ') + '.') + '</p>' : '') +
      '</article>' + printLine('The transaction sheet is not printed from here yet.');
  }

  function deal(host, S, id) {
    var DS = global.GVC_DEAL_SHEET, mp = marketPart(S);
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
