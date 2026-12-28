/* ============================================================
   JOB PAGE: leads on a development (stage 11d, part 1).

     GVC_JP.leads.wire(host, ctx)   → draws the Leads card into host (empty when there is nothing to say)
       ctx = { dev, see, jobs, call, W, esc }
         dev   the development's row (dev_projects)       see   GVC_SEES.of(who)
         jobs  the listings on it, { devProjectId, agentIds } each, plus the page's own job (W.devAgentIds)
         call  the page's P.call(path, init)

   One short card: how many people came in on their own in the last 30 days, most from which place, and the day of the last
   one. The sentences are leads.js's (cardText); this file decides who may see the card, reads the counts and draws it.
   Who: the owner, admins and marketing on every development; an ops manager on every development the page already opens;
   an agent on a development they sell a listing of. Never the shared sign-in. The links into Follow Up Boss: the owner, admins,
   and an ops manager for places in their own markets (openLeads; lead_door_names, 0065).
   A read that fails, or any state but "on", draws nothing: never "no one yet". Counts only; nothing from a person.
   The page redraws now and then, so the reads are kept for a minute per development.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var kept = null;   // { id, at, promise, cardOn, hosts }

  function mayShow(ctx) {
    var see = ctx.see, mode = see && see.leads;
    if (!see || !ctx.dev || !mode || mode === 'none') return false;
    if (mode === 'mine') return see.isMine({ agentIds: ctx.W.devAgentIds(ctx.dev.id, ctx.jobs) });
    return true;
  }

  /* the card's figures: null when nothing may be said, else { st, mine, rows } (rows = each place's days in the 30) */
  function read(ctx, cardOn) {
    var LD = global.GVC_LEADS, day = LD.nyDay(new Date());
    return LD.readState(ctx.call).then(function (st) {
      var m = LD.mode(st, day);
      if (m !== 'ok' && m !== 'stale') return null;
      cardOn();   // only now is a card going to be drawn: the first moment a placeholder may show
      return LD.readPlaces(ctx.call).then(function (places) {
        if (!places) return null;
        var mine = places.filter(function (p) { return !p.unnamed && p.devId === ctx.dev.id; });
        if (!mine.length) return { st: st, mode: m, mine: mine, rows: [] };
        return Promise.all(mine.map(function (p) { return LD.readUnnamedDays(ctx.call, p, st.readDay); })).then(function (rows) {
          return rows.some(function (r) { return r === null; }) ? null : { st: st, mode: m, mine: mine, rows: rows };
        });
      });
    }).then(null, function () { return null; });
  }

  function paint(ctx, d) {
    var LD = global.GVC_LEADS, esc = ctx.esc, owner = ctx.see.can('editLeads'), body, links = '', total = null;
    if (!d) return '';
    if (!d.mine.length) {
      // a development with no place yet: the people who can act on it are told; a dormant or finished one is not drawn at all
      if (ctx.see.leads !== 'all' || !ctx.W.isLiveDev(ctx.dev)) return '';
      body = '<p>' + esc(LD.NOT_COUNTED) + '</p>' + (owner ? '<ul class="ld-links"><li><a class="link" href="../match/#leadDoors">' + esc(LD.EDIT_BUTTON) + '</a></li></ul>' : '');
    } else {
      total = 0; var newest = d.mine.reduce(function (n, p) { return p.lastDay && (!n || p.lastDay > n) ? p.lastDay : n; }, null);
      var byDoor = d.mine.map(function (p, i) {
        var n = LD.sumWindow(d.rows[i], d.st.readDay);
        total += n;
        d.rows[i].forEach(function (r) { if (+r.n > 0 && (!newest || String(r.day).slice(0, 10) > newest)) newest = String(r.day).slice(0, 10); });
        return { label: p.label, n: n };
      });
      body = '<p>' + esc(LD.cardText({ mode: d.mode, readDay: d.st.readDay, total: total, byDoor: byDoor, placeCount: d.mine.length, lastDay: newest })) + '</p>';
      if (ctx.see.can('openLeads')) {
        links = d.mine.filter(function (p) { return /^https:\/\//.test(p.listUrl) && (ctx.see.markets === null || ctx.see.markets.indexOf(p.market) !== -1); }).map(function (p) {
          return '<li><a class="link" href="' + esc(p.listUrl) + '" target="_blank" rel="noopener">Open ' + esc(p.label) + ' in Follow Up Boss</a></li>';
        }).join('');
        if (links) body += '<ul class="ld-links">' + links + '</ul>';
      }
    }
    return '<div class="card" id="leadsCard"><div class="card-h"><div><h2>Leads</h2></div><span class="card-n">' + (total === null ? 'Not counted yet' : total + ' in 30 days') + '</span></div>' + body + '</div>';
  }

  function wire(host, ctx) {
    if (!host) return;
    if (!global.GVC_LEADS || !mayShow(ctx)) { host.innerHTML = ''; return; }
    host.innerHTML = '';   // nothing, and no margin, until the counts are known to be on
    if (!kept || kept.id !== ctx.dev.id || Date.now() - kept.at > 60000) {
      var k = kept = { id: ctx.dev.id, at: Date.now(), cardOn: false, hosts: [] };
      k.promise = read(ctx, function () { k.cardOn = true; k.hosts.forEach(function (h) { if (global.GVC_SKEL) GVC_SKEL.show(h, 'card', 1); }); });
    }
    var cur = kept;
    cur.hosts.push(host);
    if (cur.cardOn && global.GVC_SKEL) GVC_SKEL.show(host, 'card', 1);
    cur.promise.then(function (d) {
      if (global.GVC_SKEL) GVC_SKEL.done(host);
      host.innerHTML = paint(ctx, d);
    });
  }

  JP.leads = { wire: wire };
})(typeof window !== 'undefined' ? window : globalThis);
