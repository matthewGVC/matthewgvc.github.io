/* ============================================================
   JOB PAGE: the Seller and attorney card (stage 7, decision 53; migration 0031).

     GVC_JP.sellers.html(ctx)       → the card's HTML ('' where there is no card)
     GVC_JP.sellers.wire(host, ctx) → reads the card's own data and wires its Edit button
       ctx = { kind, row, dev, me, canFacts, W, esc }   canFacts: owner, admin and ops (they edit; everyone else reads)

   The card is for New York deals only (GVC_MARKETS.cheatSheet), never a pitch or a development, and never
   for the shared sign-in: it is not drawn and nothing is fetched for it. The seller names and the seller's
   attorney live in their own table (deal_sellers) with their own log (deal_seller_changes): they are not
   part of the facts form, any piece, GVC_PIECEJOB or the job page's change log (`changes`), and they are
   never printed ("Shown on the Cheat Sheet. Never printed."; the page also hides the card under @media print).
   Saved through save_deal_sellers (a version check: "Someone else changed this. Reload to see it.").
   Its own history shows inside the card; the values only to owner, admin and ops.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var FIELDS = [['sellers', 'Seller names'], ['attorney_name', 'Attorney'], ['attorney_firm', 'Firm'], ['attorney_phone', 'Phone'], ['attorney_email', 'Email']];
  var LABEL = {}; FIELDS.forEach(function (f) { LABEL[f[0]] = f[1]; });
  var CONFLICT = 'Someone else changed this. Reload to see it.';
  var S = { id: null, data: null, log: [], editing: false, msg: '', loaded: false, failed: false };

  function shown(ctx) {
    return ctx.kind === 'listing' && !ctx.dev && !!global.GVC_SEES && global.GVC_SEES.can(ctx.me, 'readSellers') && !!(ctx.row && global.GVC_MARKETS && global.GVC_MARKETS.cheatSheet(ctx.row.market));
  }

  function html(ctx) {
    if (!shown(ctx)) return '';
    return '<div class="card" id="sellersCard"><div class="card-h"><div><h2>Seller and attorney</h2></div><span class="card-n" id="sellersN"></span></div>' +
      '<div id="sellersBody" aria-busy="true"><span class="skel-sr">Loading</span><div class="skel" aria-hidden="true"><div class="skel-line"><span class="skel-bar w"></span></div><div class="skel-line"><span class="skel-bar s"></span></div></div></div>' +
      (ctx.canFacts ? '<div class="fbtn"><button class="b sm" type="button" id="sellersEdit" hidden>Edit</button></div>' : '') + '<p class="soft" style="font-size:12px;margin-top:12px">Shown on the Cheat Sheet. Never printed.</p></div>';
  }

  function read(ctx) {
    var P = global.GVC_PROPS, id = encodeURIComponent(ctx.row.id);
    return Promise.all([
      P.call('/rest/v1/deal_sellers?property_id=eq.' + id + '&select=sellers,attorney_name,attorney_firm,attorney_phone,attorney_email,version,updated_at'),
      P.call('/rest/v1/deal_seller_changes?property_id=eq.' + id + '&select=field,old_value,new_value,asked_by,at&order=at.desc&limit=12').then(function (r) { return r || []; }, function () { return []; })
    ]).then(function (r) { S.data = (r[0] && r[0][0]) || null; S.log = r[1]; S.failed = false; S.loaded = true; }, function () { S.failed = true; S.loaded = true; });
  }

  function paint(host, ctx) {
    var esc = ctx.esc, body = host.querySelector('#sellersBody'), btn = host.querySelector('#sellersEdit');
    if (!body) return;
    if (btn) btn.hidden = !S.loaded || S.failed || S.editing;
    if (!S.loaded && !S.failed) return;   // still reading: the skeleton stays
    body.removeAttribute('aria-busy');
    if (S.failed) { body.innerHTML = '<p class="soft">The seller lines couldn\'t load just now.</p>'; return; }
    var d = S.data || {}, n = host.querySelector('#sellersN');
    if (n) n.textContent = FIELDS.some(function (f) { return d[f[0]]; }) ? 'On file' : 'None on file';
    if (S.editing) {
      body.innerHTML = '<div class="fed" style="display:grid;gap:8px">' + FIELDS.map(function (f) {
        return '<label style="display:grid;gap:4px;font-size:13px">' + esc(f[1]) + (f[0] === 'sellers'
          ? '<textarea class="inp" rows="3" data-f="sellers" style="height:auto;padding:8px 12px" placeholder="One name per line">' + esc(d.sellers || '') + '</textarea>'
          : '<input class="inp" data-f="' + f[0] + '" value="' + esc(d[f[0]] || '') + '"' + (f[0] === 'attorney_email' ? ' type="email"' : '') + '>') + '</label>';
      }).join('') + '<div style="display:flex;gap:8px"><button class="b primary sm" type="button" id="sellersSave">Save</button><button class="b sm" type="button" id="sellersCancel">Cancel</button></div>' +
        '<p class="fmsg" id="sellersMsg" role="alert">' + esc(S.msg) + '</p></div>';
      return;
    }
    var rows = FIELDS.filter(function (f) { return d[f[0]]; });
    body.innerHTML = (rows.length ? '<table class="ft"><tbody>' + rows.map(function (f) {
      return '<tr><th>' + esc(f[1]) + '</th><td data-raw style="white-space:pre-line">' + esc(d[f[0]]) + '</td></tr>';
    }).join('') + '</tbody></table>' : '<p class="soft">No seller or attorney on file.' + (ctx.canFacts ? ' Use Edit to add them.' : '') + '</p>') +
      (S.msg ? '<p class="fmsg" role="status">' + esc(S.msg) + '</p>' : '') + history(ctx);
  }

  function history(ctx) {
    if (!S.log.length) return '';
    var esc = ctx.esc, W = ctx.W, editor = !!ctx.canFacts;
    return '<details style="margin-top:12px"><summary style="cursor:pointer;font-size:13px">History</summary><ul class="log" id="sellersLog">' + S.log.map(function (c) {
      var what = (LABEL[c.field] || c.field) + ' changed' + (editor ? ': ' + (c.old_value ? '"' + String(c.old_value).replace(/\s*\n\s*/g, ', ') + '"' : 'nothing') + ' to ' + (c.new_value ? '"' + String(c.new_value).replace(/\s*\n\s*/g, ', ') + '"' : 'nothing') : '');
      return '<li><span class="dt m"></span><div data-raw>' + esc(what) + (c.asked_by ? '<small>' + esc(c.asked_by) + '</small>' : '') + '</div><span class="w">' + esc(W && W.fmtDay ? W.fmtDay(c.at) : String(c.at).slice(0, 10)) + '</span></li>';
    }).join('') + '</ul></details>';
  }

  function explain(e) {
    var msg = String((e && e.message) || '');
    if (/conflict/.test(msg)) return CONFLICT;
    if (global.GVC_WORDS && global.GVC_WORDS.refused(msg)) return global.GVC_WORDS.REFUSED;
    if (/not an NYC deal/i.test(msg)) return 'The seller card is for New York listings.';
    return 'Couldn\'t save that. Try again.';
  }

  function wire(host, ctx) {
    if (!shown(ctx)) return;
    var id = ctx.row.id;
    if (S.id !== id) { S = { id: id, data: null, log: [], editing: false, msg: '', loaded: false, failed: false }; }
    var go = function () { paint(host, ctx); };
    go();
    var btn = host.querySelector('#sellersEdit');
    if (btn) btn.addEventListener('click', function () { S.editing = true; S.msg = ''; go(); });
    host.addEventListener('click', function (e) {
      if (e.target.id === 'sellersCancel') { S.editing = false; S.msg = ''; go(); }
      if (e.target.id === 'sellersSave') save(host, ctx, go);
    });
    read(ctx).then(go);
  }

  function save(host, ctx, go) {
    var d = S.data || {}, set = {}, msg = host.querySelector('#sellersMsg');
    host.querySelectorAll('[data-f]').forEach(function (el) {
      var v = el.value.trim(), was = d[el.dataset.f] || '';
      if (v !== was) set[el.dataset.f] = v;
    });
    if (!Object.keys(set).length) { S.editing = false; S.msg = ''; go(); return; }
    var b = host.querySelector('#sellersSave'); if (b) b.disabled = true;
    if (msg) msg.textContent = 'Saving…';
    var body = { p_property: ctx.row.id, p_version: d.version || 0, p_set: set };
    global.GVC_PROPS.call('/rest/v1/rpc/save_deal_sellers', { method: 'POST', body: JSON.stringify(body) }).then(function () {
      S.editing = false; S.msg = 'Saved.'; return read(ctx);
    }, function (e) {
      S.msg = explain(e);
      var again = /conflict/.test(String((e && e.message) || '')) ? read(ctx).then(function () { S.editing = false; }) : Promise.resolve();
      return again;
    }).then(go);
  }

  JP.sellers = { html: html, wire: wire, FIELDS: FIELDS, CONFLICT: CONFLICT };
})(window);
