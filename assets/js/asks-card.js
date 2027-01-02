/* ============================================================
   OVERVIEW: what has been asked for (piece_asks, 0097).

     GVC_ASKS_CARD.mount(host, { me, see })   "Requests" for whoever takes asks (the owner, admins and marketing): every open one, late first.
                                              "Your requests" for anyone else: their own, and those ended in the last 14 days. Nothing when there are none.

   Read once, when the page opens. The open ones and the ended ones are read apart, so old ones never push an open one off. Each
   line opens its job; a job the person can't open any more (an agent's sold listing) is named with no link: the database gives
   back no address for it. A listing is named as it is now, whatever it was called when it was asked, and one that has sold, rented or
   come off the market says so.
   ============================================================ */
(function (global) {
  'use strict';
  var A = global.GVC_ASKS, DAYS = 14;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function href(a) {
    var d = a.dev_projects, p = a.pitches, r = a.properties;
    return r ? 'job/?listing=' + encodeURIComponent(r.slug) : p ? 'job/?pitch=' + encodeURIComponent(p.slug) : d ? 'job/?dev=' + encodeURIComponent(d.slug) : '';
  }
  function over(r) { return r && ['Sold', 'Rented', 'Off market', 'Archived'].indexOf(r.stage) !== -1 ? ' <span class="ask-w">' + esc(r.stage) + '</span>' : ''; }
  function item(a) {
    var to = href(a), t = '<b data-raw>' + esc((a.properties && a.properties.label) || a.job_name) + '</b>' + over(a.properties) + '<span class="ask-w">' + esc(A.title(a)) + (A.late(a) ? ' <span class="soon">Late</span>' : '') + '</span>';
    return '<li class="ask' + (A.going(a) ? '' : ' over') + '">' + (to ? '<a class="ask-j" href="' + esc(to) + '">' + t + '</a>' : '<div class="ask-j">' + t + '</div>') + '<p class="ask-n" data-raw>' + esc(a.note) + '</p><p class="ask-w">' + esc(A.line(a)) + (A.going(a) ? '' : ' <span data-raw>' + esc(A.ended(a)) + '</span>') + (A.unwanted(a) ? ' <b>' + esc(A.unwanted(a)) + '</b>' : '') + '</p>' +
      (A.where(a) && (A.going(a) || A.at(a) === 'asana') ? '<p class="ask-w">' + esc(A.where(a)) + (a.task.gid ? ' <a href="https://app.asana.com/0/0/' + esc(a.task.gid) + '" target="_blank" rel="noopener">Open in Asana</a>' : '') + '</p>' : '') + '</li>';
  }
  function mount(host, o) {
    if (!host || !A || !o.see || !o.see.can('askPiece')) return Promise.resolve();
    var takes = o.see.can('workAsks'), base = '/rest/v1/piece_asks?select=*,properties(slug,label,stage),pitches(slug)' + (takes ? '' : '&asked_name=eq.' + encodeURIComponent(o.me.name));
    var call = function (q) { return global.GVC_PROPS.call(base + q); };
    return Promise.all([call('&status=in.(open,taken)&order=asked_at&limit=200'),
      takes ? [] : call('&status=in.(done,closed)&ended_at=gte.' + encodeURIComponent(new Date(Date.now() - DAYS * 864e5).toISOString()) + '&order=ended_at.desc&limit=50')]).then(function (r) {
      var xs = A.order(r[0] || []).concat(r[1] || []);
      if (!xs.length) return xs;
      // a development's address is asked for by itself, and only its id and slug: an agent may not read the rest of one.
      // Without it, or where each is in Asana, the asks are still shown
      var devs = xs.map(function (a) { return a.dev_project_id; }).filter(function (d, i, all) { return d && all.indexOf(d) === i; });
      return Promise.all([global.GVC_PROPS.call('/rest/v1/rpc/asks_tasks', { method: 'POST', body: JSON.stringify({ p_ids: xs.map(function (a) { return a.id; }) }) }).catch(function () { return {}; }),
        devs.length ? global.GVC_PROPS.call('/rest/v1/dev_projects?select=id,slug&id=in.(' + devs.join(',') + ')').catch(function () { return []; }) : []]).then(function (got) {
        var slug = {}; (got[1] || []).forEach(function (d) { slug[d.id] = d; });
        xs.forEach(function (a) { a.task = (got[0] || {})[a.id] || null; a.dev_projects = slug[a.dev_project_id] || null; }); xs.open = (r[0] || []).length; return xs; });
    }).then(function (xs) {
      host.hidden = !xs.length;
      host.innerHTML = xs.length ? '<div class="card asks-c" id="askedCard"><div class="card-h"><div><h2>' + (takes ? 'Requests' : 'Your requests') + '</h2></div><span class="card-n">' + xs.open + ' open</span></div><ul class="asks">' + xs.map(item).join('') + '</ul></div>' : '';
    }, function () { host.hidden = false; host.innerHTML = '<div class="card asks-c" id="askedCard"><div class="card-h"><div><h2>' + (takes ? 'Requests' : 'Your requests') + '</h2></div></div><p class="soft" role="status">This couldn\'t be read. Open the page again to try once more.</p></div>'; });
  }
  global.GVC_ASKS_CARD = { mount: mount };
})(window);
