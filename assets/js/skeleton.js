/* ============================================================
   SKELETON — the one loading state for the workspace (styles: assets/css/skeleton.css).

     GVC_SKEL.show(host, kind, n)   fills host with n placeholders and marks it aria-busy
                                    kind: 'row' (a list row), 'dev' (a New Dev board row, in its card), 'card' (a card),
                                    'line' (a line of text), 'job' (an Overview row), 'table' (a Resell row),
                                    'event' (a Calendar row), 'mline' (an Errors line)
     GVC_SKEL.done(host)            clears the busy mark (call it, then draw the real content)

   The placeholders are hidden from screen readers; the host says "Loading" once instead.
   Matt, 2026-12-14: one consistent loader everywhere. Every workspace page that reads before it draws uses it.
   ============================================================ */
(function (global) {
  'use strict';
  var KINDS = {
    row: '<div class="skel-row"><span class="skel-bar t"></span><span class="skel-bar w"></span><span class="skel-bar s"></span></div>',
    card: '<div class="skel-card"><span class="skel-bar t"></span><span class="skel-bar w"></span><span class="skel-bar s"></span></div>',
    dev: '<div class="skel-row skel-dev"><span><span class="skel-bar t"></span><span class="skel-bar s"></span></span><span class="skel-life">' + new Array(7).join('<span class="skel-bar"></span>') + '</span><span class="skel-bar s"></span></div>',
    line: '<div class="skel-line"><span class="skel-bar w"></span></div>',
    job: '<div class="skel-row skel-job"><span class="skel-bar ic"></span><span class="skel-bar t"></span><span class="skel-bar pill"></span><span class="skel-bar s"></span><span class="skel-bar w"></span></div>',
    table: '<div class="skel-row skel-table">' + new Array(6).join('<span class="skel-bar"></span>') + '</div>',
    event: '<div class="skel-row skel-event"><span class="skel-bar s"></span><span><span class="skel-bar t"></span><span class="skel-bar s"></span></span><span class="skel-bar pill"></span></div>',
    mline: '<div class="skel-row skel-mline"><span class="skel-bar pill"></span><span class="skel-bar w"></span></div>'
  };

  function show(host, kind, n) {
    if (!host) return;
    var one = KINDS[kind] || KINDS.row, count = Math.max(1, Math.min(+n || 3, 12)), html = '';
    for (var i = 0; i < count; i++) html += one;
    host.setAttribute('aria-busy', 'true');
    host.innerHTML = '<span class="skel-sr">Loading</span><div class="skel' + (kind === 'dev' ? ' card' : '') + '" aria-hidden="true">' + html + '</div>';   // the board's rows sit in a card
  }

  function done(host) {
    if (!host) return;
    host.removeAttribute('aria-busy');
    var s = host.querySelector(':scope > .skel');
    if (s) host.innerHTML = '';
  }

  global.GVC_SKEL = { show: show, done: done };
})(typeof window !== 'undefined' ? window : globalThis);
