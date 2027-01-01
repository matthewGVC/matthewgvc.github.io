/* ============================================================
   OVERVIEW, for an agent: "Your buyers and tenants", their own deals under way.

     GVC_CLIENT_DEALS_CARD.mount(host, { see, rosterId })   fills `host`; none, or a read that failed: it stays empty and hidden

   Read once, when the page opens, from client_deals(): the database decides whose they are and gives an agent no agents. For the owner
   looking as an agent it gives every deal with its agents, and only that agent's are drawn.
   ============================================================ */
(function (global) {
  'use strict';
  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function mount(host, o) {
    var C = global.GVC_CLIENT_DEALS;
    if (!host || !C || !o.see || !o.see.can('readClientDeals')) return Promise.resolve(0);
    return global.GVC_PROPS.call('/rest/v1/rpc/client_deals').then(function (rows) {
      var mine = (rows || []).filter(function (d) { return d && (!d.agents || (!!o.rosterId && d.agents.indexOf(o.rosterId) !== -1)); }), at = { today: C.nyDay(Date.now()) };
      host.innerHTML = !mine.length ? '' : '<section class="card ov-clients" aria-labelledby="clients-h"><h2 id="clients-h">Your buyers and tenants</h2><p class="soft">' + esc(C.from(mine, at)) + '</p><ul>' + mine.map(function (d) {
        var to = C.asana(d), t = '<span><b data-raw>' + esc(C.title(d)) + '</b><small data-raw>' + esc(C.line(d, at)) + '</small></span>';
        return '<li>' + (to ? '<a href="' + to + '" target="_blank" rel="noopener">' + t + '<span class="ov-clients-go">Open in Asana</span></a>' : '<div>' + t + '</div>') + '</li>';
      }).join('') + '</ul></section>';
      host.hidden = !mine.length;
      return mine.length;
    }, function () { host.innerHTML = ''; host.hidden = true; return 0; });
  }
  global.GVC_CLIENT_DEALS_CARD = { mount: mount };
})(window);
