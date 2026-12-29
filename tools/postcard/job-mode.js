/* ============================================================
   POSTCARD JOB MODE (workspace v2, Slice 5, spec S5, S6): the card opened
   from a job, /tools/postcard/?listing=<slug>&card=listed|sold. Loaded by
   piece-loader.js only then; GVC_PIECEMODE runs the bar, the facts, Drive and
   saving. Just Listed and Just Sold are two pieces, each with its own record.

   From the job: address, unit, the town (neighbourhood, else city), the price
   (Just Sold: DE's closing price, else the last price), two agents, and two
   photos (the hero, then the next pick; a virtually staged one says so). The card's own: headline, message,
   sign-off, back headline, call to action, layout, bleed, the photos' crops.
   This browser's own saved card (standalone use) is never read or written.
   ============================================================ */
(function () {
  'use strict';
  var B = window.__piece, J = window.GVC_PIECEJOB, PM = window.GVC_PIECEMODE;
  var sold = new URLSearchParams(location.search).get('card') === 'sold';
  var TOOL = sold ? 'postcard-sold' : 'postcard-listed';
  var OWN = ['headline', 'message', 'sign', 'backHead', 'cta', 'layout', 'bleed', 'priceLabel'];
  var crops = {}, fileOf = {};   // a picture as drawn → its file in the job folder
  var css = document.createElement('style');
  css.textContent = 'body.piece-mode #photoDrop{display:none!important}';
  document.head.appendChild(css);

  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function keyOf(name, url) { return String(name) + '|' + String(url); }
  function pathOf(p) { return (fileOf[keyOf(p.name, p.url)] || {}).path || null; }
  /* the job's agents and the kind of card are the job's: shown, not changed here */
  function lock() {
    var pick = document.getElementById('rosterPick');
    if (pick) {
      pick.innerHTML = PM._.agentList(B.state.agents);
    }
    Array.prototype.forEach.call(document.querySelectorAll('#kindPick button'), function (b) { b.disabled = true; });
    ['#fAddress', '#fUnit'].forEach(function (sel) { var el = document.querySelector(sel); if (el) el.readOnly = true; });
  }

  PM.start({
    tool: TOOL, label: sold ? 'Just Sold postcard' : 'Just Listed postcard', prefix: sold ? 'Just Sold Postcard' : 'Just Listed Postcard',
    owners: ['listing'], panel: '#editor', kitKey: 'postcard',
    ready: function () { return B.ready(); },
    note: function (row) {
      if (row.kind === 'rental') return 'The kit has no postcard for a rental; this prints, but nothing expects it.';
      if (sold && J.FIELDS('postcard-sold', row)[0] !== 'closePrice') return 'Elliman has no closing price for this job yet, so the card prints the last asking price.';
      return '';
    },
    lay: function (doc, row, prev) {
      var base = B.sanitize({});
      crops = {};
      if (doc) {
        OWN.forEach(function (k) { if (k in doc) base[k] = doc[k]; });
        (Array.isArray(doc.photos) ? doc.photos : []).forEach(function (p) { if (p && p.path) crops[p.path] = { x: p.x, y: p.y, staged: p.staged || '' }; });
      }
      var f = J.fill(TOOL, base, row, { previous: prev });
      f.state.photos = [];
      B.set(f.state);
      return { redone: f.redone };
    },
    afterLay: function () {
      lock();
      var at = function (p) { return B.state.photos.indexOf(p); };
      J.askStaged({ list: document.getElementById('photoList'), row: '.ph-row', idOf: at, photos: function () { return B.state.photos; },
        pathOf: function () { return B.state.photos.map(function (p) { return { path: pathOf(p) }; }); },
        canEdit: function () { return PM.canEdit; }, changed: function () { if (window.GVC_UNSAVED) window.GVC_UNSAVED.touch(); B.redraw(); } });
    },
    /* a photo that prints and may be virtually staged is never printed without the words and without anyone knowing: the desktop app says why it stopped */
    notReady: function () {
      var p = B.state.photos.slice(0, B.state.layout === 'band' ? 1 : 2).filter(function (x) { return !x.staged && J.stagedHint(pathOf(x)); })[0];
      return p ? 'Is "' + p.name + '" virtually staged? Open the postcard, answer beside that photo under Photos and save, then make it again.' : null;
    },
    wants: function (d) { return { photos: J.photosFor(TOOL, d.row, d.editedPaths) || [] }; },
    apply: function (read) {
      // a second read (Reconnect) starts from what is on the card now, so an unsaved crop or answer stays
      if (B.state.photos.length) this.storable().photos.forEach(function (p) { crops[p.path] = { x: p.x, y: p.y, staged: p.staged || '' }; });
      var s = clone(B.state);
      fileOf = {};
      read.photos.forEach(function (p) { fileOf[keyOf(p.name, p.src)] = { path: p.path, modified: p.modified || null }; });
      s.photos = read.photos.map(function (p) {
        var c = crops[p.path] || {};
        return { url: p.src, name: p.name, x: Number.isFinite(+c.x) ? +c.x : 50, y: Number.isFinite(+c.y) ? +c.y : 50, w: p.w || 0, staged: c.staged || J.stagedByName(p.path) };
      });
      B.set(s);
      lock();
    },
    state: function () { return B.state; },
    storable: function () {
      var s = B.state, d = {};
      OWN.forEach(function (k) { d[k] = s[k]; });
      // by the picture itself, so Make main, Remove or a dropped photo never shift a crop onto another file
      d.photos = s.photos.map(function (p) { var f = fileOf[keyOf(p.name, p.url)]; return f ? { path: f.path, name: p.name, x: p.x, y: p.y, staged: p.staged || '' } : null; }).filter(Boolean);
      // a crop saved for a photo Drive didn't bring in this time is kept
      Object.keys(crops).forEach(function (p) {
        if (!d.photos.some(function (x) { return x.path === p; })) d.photos.push({ path: p, name: p.split('/').pop(), x: crops[p].x, y: crops[p].y, staged: crops[p].staged || '' });
      });
      return d;
    },
    printable: function () { return clone(B.state); },
    builtCtx: function () { return { photos: B.state.photos.map(function (p) { return fileOf[keyOf(p.name, p.url)] || { path: null, dropped: true }; }) }; },
    cut: function () { return B.cut(); },
    paper: function () { return B.state.bleed === 'trim' ? 'trim' : 'bleed'; }
  });
})();
