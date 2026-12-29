/* ============================================================
   BROCHURE JOB MODE (workspace v2, Slice 5, spec S4): the brochure opened
   from a job, /tools/brochure/?listing=<slug>. Loaded by piece-loader.js
   only then; GVC_PIECEMODE runs the bar, the facts, Drive and saving.

   From the job: address, town / state / zip, price (or rent), beds, baths,
   sq ft, parking, the description, the feature bullets, the listing link,
   two agents; photos (hero first, then the picks in order) and every image
   of the newest floorplan version. The brochure's own: the feature
   bullets as worded here, gallery layout and captions, photo roles and crops, which photos are virtually staged, floorplan labels, zoom and note, paper.
   Photos and plans are kept by their path in the job folder; a saved
   brochure's photo ids are reused for the same path, so its gallery cells
   still find their photos.
   ============================================================ */
(function () {
  'use strict';
  var B = window.__piece, J = window.GVC_PIECEJOB;
  var DOC_KEYS = ['images', 'gallery', 'galCaptions', 'galPage', 'strategy', 'floorplans', 'fpNote', 'coverPos', 'infoTopPos', 'paper', 'features'];
  var saved = { images: [], floorplans: [], gallery: [] };
  var pathOf = {};    // brochure image or plan id → { path, modified, version, render }
  var css = document.createElement('style');
  css.textContent = 'body.piece-mode #imgDrop,body.piece-mode #fpDrop{display:none!important}';
  document.head.appendChild(css);

  /* a photo that may be virtually staged is never printed without the words and without anyone knowing: the desktop app says why it stopped */
  function askFirst(photos) {
    var p = J.unanswered(photos, pathOf);
    return p ? 'Is "' + p.name + '" virtually staged? Open the brochure, answer beside that photo under Photos and save, then make it again.' : null;
  }

  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function byPath(list, p) { return (list || []).filter(function (x) { return x && x.path === p; })[0] || null; }

  /* the job's agents, shown and not changeable here (picked on the job page); the picker
     repaints on every draw, so this runs after each one */
  function lockAgents() {
    var pick = document.getElementById('rosterPick');
    if (!pick) return;
    pick.innerHTML = window.GVC_PIECEMODE._.agentList(B.state.agents);
  }

  window.GVC_PIECEMODE.start({
    tool: 'brochure', label: 'Brochure', prefix: 'Brochure', owners: ['listing'], panel: '#editor', kitKey: 'brochure', plans: true,
    ready: function () { return B.ready(); },
    lay: function (doc, row, prev) {
      var base = B.blank();
      if (doc) DOC_KEYS.forEach(function (k) { if (k in doc) base[k] = clone(doc[k]); });
      saved.images = Array.isArray(base.images) ? base.images.filter(function (x) { return x && x.path; }) : [];
      saved.floorplans = Array.isArray(base.floorplans) ? base.floorplans.filter(function (x) { return x && x.path; }) : [];
      saved.gallery = Array.isArray(base.gallery) ? base.gallery : [];
      var f = J.fill('brochure', base, row, { previous: prev, savedFeatures: doc ? 'features' in doc : undefined });
      f.state.images = []; f.state.floorplans = [];
      B.set(f.state);
      return { redone: f.redone };
    },
    afterLay: function () {
      lockAgents();
      J.askStaged({ list: document.getElementById('imgList'), photos: function () { return B.state.images; }, pathOf: function () { return pathOf; },
        canEdit: function () { return window.GVC_PIECEMODE.canEdit; }, changed: function () { if (window.GVC_UNSAVED) window.GVC_UNSAVED.touch(); B.redraw(); } });
    },
    wants: function (d) { return { photos: J.photosFor('brochure', d.row, d.editedPaths) || [], plans: d.plans || [] }; },
    apply: function (read) {
      // a second read (Reconnect) starts from what is on the brochure now, so unsaved edits stay
      if (Object.keys(pathOf).length) { var now = this.storable(); saved.images = now.images; saved.floorplans = now.floorplans; saved.gallery = now.gallery; }
      var s = clone(B.state), used = {}, reserved = {};
      // every saved id stays its photo's: a new photo never takes one, even when it comes first
      saved.images.concat(saved.floorplans).forEach(function (x) { if (Number.isFinite(+x.id)) reserved[+x.id] = true; });
      pathOf = {};
      var idFor = function (prev) {
        var id = prev && Number.isFinite(+prev.id) && !used[+prev.id] ? +prev.id : null;
        while (id === null || used[id] || (reserved[id] && !(prev && +prev.id === id))) id = B.nextId();
        used[id] = true;
        return id;
      };
      s.images = read.photos.map(function (p) {
        var prev = byPath(saved.images, p.path), id = idFor(prev);
        pathOf[id] = { path: p.path, modified: p.modified || null };
        return { id: id, name: p.name, url: p.src, ar: p.h ? p.w / p.h : 1.5, role: prev && prev.role ? prev.role : 'auto', staged: (prev && prev.staged) || J.stagedByName(p.path) };
      });
      s.floorplans = read.plans.map(function (p, i) {
        var prev = byPath(saved.floorplans, p.path), id = idFor(prev);
        pathOf[id] = { path: p.path, modified: p.modified || null, version: p.version, render: p.render };
        return { id: id, name: p.path.split('/').pop(), url: p.src, label: prev && prev.label ? prev.label : 'Level ' + (i + 1),
          zoom: prev ? prev.zoom : 1, tx: prev ? prev.tx : 0, ty: prev ? prev.ty : 0 };
      });
      s.gallery = saved.gallery;
      B.set(s);
      lockAgents();
    },
    state: function () { return B.state; },
    storable: function () {
      var s = B.state, d = {};
      DOC_KEYS.forEach(function (k) { d[k] = clone(s[k]); });
      d.images = s.images.map(function (im) { var p = pathOf[im.id] || {}; return { id: im.id, path: p.path || null, name: im.name, role: im.role, ar: im.ar, staged: im.staged || '' }; })
        .filter(function (im) { return im.path; });
      // a saved photo Drive didn't bring in this time keeps its place and role
      saved.images.forEach(function (im) { if (!byPath(d.images, im.path)) d.images.push(clone(im)); });
      d.floorplans = s.floorplans.map(function (f) { var p = pathOf[f.id] || {}; return { id: f.id, path: p.path || null, name: f.name, label: f.label, zoom: f.zoom, tx: f.tx, ty: f.ty }; })
        .filter(function (f) { return f.path; });
      saved.floorplans.forEach(function (f) { if (!byPath(d.floorplans, f.path)) d.floorplans.push(clone(f)); });
      // with nothing from Drive yet, the saved gallery stands (the brochure on screen has no photos to lay it out)
      if (!Object.keys(pathOf).length) d.gallery = clone(saved.gallery);
      return d;
    },
    notReady: function () { return askFirst(B.state.images.filter(function (im) { return im.role !== 'exclude'; })); },
    printable: function () {
      var s = clone(B.state);
      s.images = s.images.filter(function (im) { return im.role !== 'exclude'; });
      return s;
    },
    builtCtx: function () {
      var s = B.state;
      return {
        // an unused photo is recorded too (flagged), so the job's picks still match the record
        photos: s.images.filter(function (im) { return pathOf[im.id]; }).map(function (im) {
          var o = { path: pathOf[im.id].path, modified: pathOf[im.id].modified };
          if (im.role === 'exclude') o.excluded = true;
          return o;
        }),
        plans: s.floorplans.filter(function (f) { return pathOf[f.id]; }).map(function (f) { var p = pathOf[f.id]; return { path: p.path, modified: p.modified, version: p.version, render: p.render }; })
      };
    },
    cut: function () { return B.cut(); },
    paper: function () { return B.state.paper || 'letter'; }
  });
})();
