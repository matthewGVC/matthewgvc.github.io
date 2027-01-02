/* ============================================================
   JOB PAGE: the Photos card (spec §2.4, S17, D46).

     GVC_JP.photos.html(ctx) / wire(host, ctx)
     GVC_JP.photos.across(ctx, cover, n) → a promise of n of its finished photos ({ path, url }; .total: how many there are), picks first, leaving out the one
                                    that is `cover` (compared by look: Elliman's copy has no name in common with Drive's file)
     GVC_JP.photos.small(ctx, path)     → a picture's box; it is read from Drive and painted into the box when it comes
     GVC_JP.photos.count(row)           → how many finished photos last night's scan counted

   Sets from what Photos\ holds, with counts, each matched by
   GVC_DRIVE_RULES.photoSet (old or new name: "2 Edits" or "Edited"): Selects,
   Finals, Edits, Virtual Staged, PS, Print, Web, and Raw (a count only, never
   opened). The set shown first is the first usable one (usablePhotos:
   Selects when it has photos, then Finals, else Edits), else the first set
   with photos. When neither Finals nor Edits has any, the photos lying loose
   in Photos\ are a set too, as the Photos tile counts them (folder-health.js).
   The first nine show, and "21 more" opens the rest in place.
   Thumbnails only from JPG / PNG / WebP, read four at a time as
   they scroll into view, shrunk to 640 px and kept for this page visit. A
   file Drive won't serve within the time limit says "Drive hasn't
   downloaded this yet." on its own tile.

   Picks: a hero (star) plus an ordered list (Pick, then ↑ ↓ ×), stored as
   paths inside the job folder ("Photos/Edited/03.jpg") in photo_hero and
   photo_order; Save picks writes both and one change-log line (owner
   only). Nothing picked = the usable photos (Selects, then Finals or
   Edits) in name order. A pick is compared as stored, so one in an
   old-named folder still shows. A pick whose
   file is gone shows "Missing on Drive" and stays until removed. A photo is
   never shown by its file name (Matt, 11-03): "Photo 3" is its place in its
   folder in name order (the order the pieces use), with its thumbnail;
   without Drive here, its set's name ("Edited photo").
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var IMG = /\.(jpe?g|png|webp)$/i;
  var HERE = (global.document.currentScript || {}).src || global.location.href;
  /* the photo sets in the order shown, by GVC_DRIVE_RULES.photoSet key */
  var SETS = [['selects', 'Selects'], ['finals', 'Finals'], ['edits', 'Edits'], ['staged', 'Virtual Staged'], ['ps', 'PS'],
    ['print', 'Print'], ['web', 'Web'], ['raw', 'Raw']];
  var SET_LABEL = {};
  SETS.forEach(function (s) { SET_LABEL[s[0]] = s[1]; });
  var LIMIT = 4, WIDTH = 640, FIRST = 9;   // the photos drawn before "21 more"
  var every = false;     // "21 more" was pressed

  var draft = null;      // { hero, order, msg } unsaved picks, kept across a redraw
  var setKey = null;     // the set shown; null until the folder is read (then the first usable set)
  var thumbs = {};       // path → { url } | { fail }
  var queue = [], queued = {}, inflight = 0, waits = {};   // waits: path → who is told when it is here
  var lists = {};        // folder/dir → Promise<entries>
  var missing = {};      // path → true once its folder was read without it
  var ctxNow = null;
  var nums = {};         // path → its place in its folder, in name order ("Photo 3")

  function base(p) { return String(p || '').split('/').pop(); }
  /* a photo in plain words: its place in its folder once read, else its set's name ("Edited photo"),
     else the folder it is in */
  function label(path) {
    if (nums[path]) return 'Photo ' + nums[path];
    var dir = String(path || '').split('/').slice(-2, -1)[0];
    var set = dir && SET_LABEL[global.GVC_DRIVE_RULES.photoSet(dir)];
    if (set) return ({ Edits: 'Edited', Finals: 'Final', Selects: 'Selected' }[set] || set) + ' photo';
    return dir && !/^photos$/i.test(dir) ? dir.charAt(0).toUpperCase() + dir.slice(1).toLowerCase() + ' photo' : 'Photo';
  }
  function number(dir, entries) {
    entries.filter(function (e) { return e.kind === 'file' && IMG.test(e.name); }).map(function (e) { return e.name; })
      .sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); })
      .forEach(function (n, i) { nums[dir + '/' + n] = i + 1; });
  }
  function thumbHtml(path, esc) {
    var t = thumbs[path];
    return '<span class="pkt" data-pkt="' + esc(path) + '">' + (t && t.url ? '<img alt="" src="' + esc(t.url) + '">' : '') + '</span>';
  }
  function picks(row) {
    if (draft) return draft;
    return { hero: row.photo_hero || null, order: (row.photo_order || []).slice(), msg: '' };
  }
  function changed(row) {
    if (!draft) return false;
    return (draft.hero || null) !== (row.photo_hero || null) || JSON.stringify(draft.order) !== JSON.stringify(row.photo_order || []);
  }

  /* ---------- Drive reads ---------- */
  function listing(ctx, dir) {
    var key = ctx.row.drive_folder + '|' + dir;
    if (!lists[key]) {
      lists[key] = JP.drive.timed(global.GVC_DRIVE.listJob(ctx.row.drive_folder, dir, { timeoutMs: JP.drive.ms(), home: ctx.row })).then(function (xs) {
        return (xs || []).filter(function (e) { return global.GVC_DRIVE_RULES.of(ctx.row).allowedInJob(dir + '/' + e.name) && !(e.kind !== 'directory' && global.GVC_DRIVE_RULES.isJunk(e.name)); });
      });
      lists[key].catch(function () {});
    }
    return lists[key];
  }

  /* the first page of a PDF (a showsheet on its Marketing picture), by pdf.js (assets/vendor/pdfjs 6.5.438), fetched the first time one is wanted */
  var pdfjs = null;
  function firstPage(file) {
    pdfjs = pdfjs || import('../../vendor/pdfjs/pdf.min.mjs').then(function (lib) { lib.GlobalWorkerOptions.workerSrc = new URL('../../vendor/pdfjs/pdf.worker.min.mjs', HERE).href; return lib; });
    return Promise.all([pdfjs, file.arrayBuffer()]).then(function (x) {
      var job = x[0].getDocument({ data: x[1] });
      return job.promise.then(function (d) { return d.getPage(1); }).then(function (p) {
        var v = p.getViewport({ scale: 1 }), c = global.document.createElement('canvas');
        v = p.getViewport({ scale: WIDTH / v.width }); c.width = Math.round(v.width); c.height = Math.round(v.height);
        return p.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: v }).promise.then(function () { job.destroy(); return c; });
      });
    });
  }
  function shrink(file, path) {
    return (/\.pdf$/i.test(path || '') ? firstPage(file) : global.createImageBitmap(file)).then(function (bmp) {
      var w = Math.min(WIDTH, bmp.width), h = Math.max(1, Math.round(bmp.height * w / bmp.width));
      var c = global.document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(bmp, 0, 0, w, h);
      if (bmp.close) bmp.close();
      return new Promise(function (res) { c.toBlob(function (b) { res(global.URL.createObjectURL(b || file)); }, 'image/jpeg', 0.82); });
    });
  }
  function paintTile(path) {
    var t = thumbs[path];
    global.document.querySelectorAll('[data-ph]').forEach(function (el) {
      if (el.dataset.ph !== path || !t) return;
      var box = el.querySelector('.pi');
      if (t.url) {
        if (!box.querySelector('img')) { var im = global.document.createElement('img'); im.alt = label(path); im.src = t.url; box.textContent = ''; box.appendChild(im); }
      } else { box.textContent = t.fail; box.classList.add('pfail'); }
    });
    // the same photo in the picks list
    if (t && t.url) global.document.querySelectorAll('[data-pkt]').forEach(function (el) {
      if (el.dataset.pkt !== path || el.querySelector('img')) return;
      var im = global.document.createElement('img'); im.alt = ''; im.src = t.url; el.appendChild(im);
    });
  }
  function pump() {
    while (inflight < LIMIT && queue.length) {
      (function (path) {
        inflight++;
        JP.drive.timed(global.GVC_DRIVE.readJobFile(ctxNow.row.drive_folder, path, { timeoutMs: JP.drive.ms(), home: ctxNow.row }).then(function (f) { return shrink(f, path); })).then(function (url) {
          thumbs[path] = { url: url };
        }, function (e) {
          thumbs[path] = { fail: e && e.timeout ? JP.drive.FAIL : 'Can\'t show this photo.' };
        }).then(function () { inflight--; paintTile(path); (waits[path] || []).forEach(function (f) { f(thumbs[path]); }); delete waits[path]; pump(); });
      })(queue.shift());
    }
  }
  function want(path) {
    if (thumbs[path] || queued[path]) return;
    queued[path] = true; queue.push(path); pump();
  }

  function load(path) { return new Promise(function (res) { if (thumbs[path]) return res(thumbs[path]); (waits[path] = waits[path] || []).push(res); want(path); }); }

  /* ---------- the photos across the top, and the Marketing pictures ---------- */
  function count(row) { var c = ((((row.scan || {}).health || {}).counts || {}).photos) || {}; return +(c.usable != null ? c.usable : c.edited) || 0; }
  /* the hero and the picks, then the finished set in name order; never a storage unit, a parking space or a plan */
  function best(ctx) {
    ctxNow = ctx;
    return JP.drive.folder(ctx).then(function (x) {
      var sets = setsOf(x.tree) || [], counts = {};
      sets.forEach(function (s) { counts[s.key] = s.count; });
      var key = global.GVC_DRIVE_RULES.usablePhotos(counts).first, set = sets.filter(function (s) { return s.key === (key || 'loose') && s.count; })[0];
      return set ? listing(ctx, set.path).then(function (xs) {
        number(set.path, xs);
        return xs.filter(function (e) { return e.kind === 'file' && IMG.test(e.name) && !/\b(storage|parking|floor ?plan)\b/i.test(e.name.replace(/_/g, ' ')) && !global.GVC_DRIVE_RULES.of(ctx.row).privateName(set.path + '/' + e.name); }).map(function (e) { return set.path + '/' + e.name; })
          .sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); });
      }).then(function (files) { files.total = set.count; return files; }) : [];
    }).then(function (files) {
      var all = [ctx.row.photo_hero].concat(ctx.row.photo_order || [], files).filter(function (p, i, all) { return p && all.indexOf(p) === i && global.GVC_DRIVE_RULES.of(ctx.row).allowedInJob(p) && !global.GVC_DRIVE_RULES.of(ctx.row).privateName(p); });
      all.total = files.total || 0; return all;
    });
  }
  /* what a photo looks like in 64 yes-or-nos (is each patch darker than the one beside it?); null when it can't be read */
  function look(url) {
    return new Promise(function (res) {
      if (!url) return res(null);
      var im = new global.Image(); im.crossOrigin = 'anonymous';
      im.onerror = function () { res(null); };
      im.onload = function () {
        try {
          var c = global.document.createElement('canvas'), x, d, out = []; c.width = 9; c.height = 8; x = c.getContext('2d'); x.drawImage(im, 0, 0, 9, 8); d = x.getImageData(0, 0, 9, 8).data;
          for (var i = 0; i < 72; i++) if (i % 9 < 8) out.push(d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2] < d[i * 4 + 4] + d[i * 4 + 5] + d[i * 4 + 6]);
          res(out);
        } catch (e) { res(null); }
      };
      im.src = url;
    });
  }
  function alike(a, b) { return !!a && !!b && a.filter(function (v, i) { return v !== b[i]; }).length <= 10; }
  function across(ctx, cover, n) {
    return Promise.all([best(ctx), look(cover)]).then(function (r) {
      var left = r[0].slice(0, 3 * n + 1), got = [];
      var more = function () {
        var batch = left.splice(0, n + (cover && !got.length ? 1 : 0) - got.length);
        if (!batch.length || got.length >= n) { got = got.slice(0, n); got.total = r[0].total; return got; }
        return Promise.all(batch.map(function (p) { return load(p).then(function (t) { return t.url ? look(t.url).then(function (l) { return alike(l, r[1]) ? null : { path: p, url: t.url }; }) : null; }); }))
          .then(function (xs) { got = got.concat(xs.filter(Boolean)); return more(); });
      };
      return more();
    });
  }
  function small(ctx, path) { ctxNow = ctx; want(path); return thumbHtml(path, ctx.esc); }

  /* ---------- the card ---------- */
  function setsOf(tree) {
    var ph = (tree.children || []).filter(function (c) { return c.kind === 'directory' && !c.skipped && /^photos$/i.test(c.name); })[0];
    if (!ph) return null;
    var out = [], dirs = function (n) { return (n.children || []).filter(function (c) { return c.kind === 'directory' && !c.skipped; }); }, setName = global.GVC_DRIVE_RULES.photoSet;
    // a set sits in Photos itself, or one folder down (Photos/Assets/Edited): last night's count finds it there too (folder-health.js)
    var places = dirs(ph).map(function (d) { return { d: d, path: ph.name + '/' + d.name }; });
    dirs(ph).forEach(function (h) { if (!setName(h.name) && !/^archive$/i.test(h.name)) dirs(h).forEach(function (d) { places.push({ d: d, path: ph.name + '/' + h.name + '/' + d.name }); }); });
    SETS.forEach(function (s) {
      var at = places.filter(function (x) { return setName(x.d.name) === s[0]; })[0], d = at && at.d;
      if (!d) return;
      var files = (d.children || []).filter(function (c) { return c.kind === 'file'; });
      out.push({ key: s[0], label: s[1], path: at.path, count: s[0] === 'raw' ? files.length : files.filter(function (f) { return IMG.test(f.name); }).length });
    });
    // the tile above counts these when there is no finished set (folder-health.js), so they are drawn too
    var loose = (ph.children || []).filter(function (c) { return c.kind === 'file' && IMG.test(c.name); }).length;
    if (loose && !out.some(function (s) { return (s.key === 'finals' || s.key === 'edits') && s.count; })) out.unshift({ key: 'loose', label: 'Photos', path: ph.name, count: loose });
    return out;
  }

  /* is there any photo at all, finished or not? From Drive's tree, else last night's counts */
  function any(ctx, tree) {
    if (tree) return (setsOf(tree) || []).some(function (s) { return s.count > 0; });
    var c = ((((ctx.row.scan || {}).health || {}).counts || {}).photos) || {};
    return Object.keys(c).some(function (k) { return +c[k] > 0; });
  }

  /* photos in Selects alone: no Finals, Edits or loose ones, so the scan lists none (folder-health.js), while its count has them */
  function selectsOnly(ctx, tree) {
    var n = ctx.row.scan || {}, c = (((n.health || {}).counts || {}).photos) || {};
    // an archived Edits or Finals is in the scan's count, but the scan then lists no current photo (and leaves photos out when it lists none)
    var now = ((n.health || {}).counts || {}).selectsNow;
    if (!tree && (now !== undefined || (n.pieces && n.pieces.photos))) return (now === undefined ? +c.selects : +now) > 0 && !((n.pieces || {}).photos || []).some(function (f) { return !f.archived; });
    if (tree) { c = {}; (setsOf(tree) || []).forEach(function (s) { c[s.key === 'edits' || s.key === 'loose' ? 'edited' : s.key] = s.count; }); }
    return +c.selects > 0 && !(+c.finals > 0) && !(+c.edited > 0);
  }

  function tile(path, ctx, p) {
    var esc = ctx.esc, name = label(path), hero = p.hero === path, picked = p.order.indexOf(path) !== -1, t = thumbs[path];
    var inner = t && t.url ? '<img alt="' + esc(name) + '" src="' + esc(t.url) + '">' : t ? esc(t.fail) : '';
    var btns = ctx.canEdit ? '<span class="pb"><button class="b sm' + (hero ? ' primary' : '') + '" type="button" data-hero="' + esc(path) + '" aria-pressed="' + hero + '" aria-label="Make ' + esc(name) + ' the hero">★</button>' +
      '<button class="b sm" type="button" data-pick="' + esc(path) + '" aria-pressed="' + picked + '">' + (picked ? 'Picked' : 'Pick') + '</button></span>' : '';
    return '<div class="pt' + (hero ? ' hero' : '') + '" data-ph="' + esc(path) + '"><div class="pi' + (t && t.fail ? ' pfail' : '') + '">' + inner + '</div><span class="pn">' + esc(name) + '</span>' + btns + '</div>';
  }

  function picksHtml(ctx) {
    var esc = ctx.esc, r = ctx.row, p = picks(r), out = '';
    var miss = function (path) { return missing[path] ? ' <span class="chip stale">Missing on Drive</span>' : ''; };
    out += '<p class="phh">' + (p.hero ? 'Hero: ' + thumbHtml(p.hero, esc) + esc(label(p.hero)) + miss(p.hero) : 'No hero picked.') + '</p>';
    if (!p.order.length) out += '<p class="soft" style="font-size:13px">Nothing picked: every piece uses the finished photos (Selects, then Finals or Edits) in name order.</p>';
    else out += '<ol class="picks">' + p.order.map(function (path, i) {
      return '<li data-pk="' + esc(path) + '">' + thumbHtml(path, esc) + '<span class="pn">' + esc(label(path)) + '</span>' + (p.hero === path ? ' <span class="chip made">Hero</span>' : '') + miss(path) +
        (ctx.canEdit ? '<span class="pa"><button class="b sm" type="button" data-up="' + i + '" aria-label="Move ' + esc(label(path)) + ' up"' + (i ? '' : ' disabled') + '>↑</button>' +
          '<button class="b sm" type="button" data-down="' + i + '" aria-label="Move ' + esc(label(path)) + ' down"' + (i < p.order.length - 1 ? '' : ' disabled') + '>↓</button>' +
          '<button class="b sm" type="button" data-star="' + i + '" aria-label="Make ' + esc(label(path)) + ' the hero">★</button>' +
          '<button class="b sm" type="button" data-drop="' + i + '" aria-label="Remove ' + esc(label(path)) + '">×</button></span>' : '') + '</li>';
    }).join('') + '</ol>';
    if (ctx.canEdit && (changed(r) || (draft && draft.msg))) out += '<div class="fbtn"><button class="b primary sm" type="button" id="phSave"' + (changed(r) ? '' : ' disabled') + '>Save picks</button>' +
      '<button class="b sm" type="button" id="phUndo">Undo</button></div>';
    out += '<p class="fmsg" id="phMsg" role="alert">' + esc((draft && draft.msg) || '') + '</p>';
    return out;
  }

  function html(ctx) {
    var m = JP.drive.mode(ctx), body;
    if (m === 'live' || m === 'checking') body = '<p class="soft skel-wait" data-reading>' + (m === 'checking' ? 'Checking Drive…' : 'Reading the folder…') + '</p>';
    else if (m === 'scan') {
      var c = ((((ctx.row.scan || {}).health || {}).counts || {}).photos) || {};
      var n = c.usable != null ? +c.usable || 0 : +c.edited || 0;   // the usable photos (GVC_HEALTH); an older scan: edited
      body = (ctx.row.scan && ctx.row.scan.scannedAt ? '<p class="soft" style="font-size:13px">' + n + ' finished photos in the folder.</p>' : '') +
        '<p class="soft" style="font-size:13px"><button class="linkb" type="button" data-connect-drive>Connect Drive</button> to see the photos.</p>';   // Drive isn't connected here: the person connects it themselves
    } else body = '<p class="soft">' + (ctx.canEdit ? 'Link the job\'s Drive folder to see its photos.' : 'No photos to show until its Drive folder is linked.') + '</p>';   // who can't link one isn't told to
    // Watermark folds into the photo step (D16): staged photos are marked there, then saved back to the folder
    return '<div id="photosCard"><div id="phBody">' + body + '</div><div id="phPicks">' + picksHtml(ctx) + '</div>' +
      // the Watermark tool is Matt's alone (tools sit behind his sign-in), so only the owner is offered the link
      (ctx.canEdit ? '<div class="fbtn"><a class="b sm" id="phWatermark" href="../../tools/watermark/" target="_blank" rel="noopener" title="Mark staged photos as Virtually Staged or Renovated">Watermark</a></div>' : '') + '</div>';
  }

  function checkMissing(ctx, host) {
    var p = picks(ctx.row), paths = (p.hero ? [p.hero] : []).concat(p.order);
    var dirs = {};
    paths.forEach(function (path) {
      var d = String(path).split('/').slice(0, -1).join('/');
      if (d && global.GVC_DRIVE_RULES.of(ctx.row).allowedInJob(path)) (dirs[d] = dirs[d] || []).push(path);
    });
    Object.keys(dirs).forEach(function (d) {
      listing(ctx, d).then(function (xs) {
        number(d, xs);
        var names = xs.map(function (x) { return x.name; });
        dirs[d].forEach(function (path) { if (names.indexOf(base(path)) === -1) missing[path] = true; });
      }, function (e) {
        if (e && !e.timeout && /NotFound/.test(e.name || '')) dirs[d].forEach(function (path) { missing[path] = true; });
      }).then(function () { wirePicks(host, ctx); });
    });
  }

  function wirePicks(host, ctx) {
    var box = host.querySelector('#phPicks');
    if (!box) return;
    var at = box.contains(global.document.activeElement) ? JP.held.of(global.document.activeElement) : null;   // drawn again under someone's hands
    box.innerHTML = picksHtml(ctx);
    JP.held.back(at);
    var r = ctx.row;
    var edit = function (fn) {
      var p = picks(r);
      draft = { hero: p.hero, order: p.order.slice(), msg: '' };
      fn(draft);
      wirePicks(host, ctx); markTiles(host, ctx);
    };
    box.querySelectorAll('[data-up]').forEach(function (b) { b.addEventListener('click', function () { edit(function (d) { var i = +b.dataset.up; d.order.splice(i - 1, 0, d.order.splice(i, 1)[0]); }); }); });
    box.querySelectorAll('[data-down]').forEach(function (b) { b.addEventListener('click', function () { edit(function (d) { var i = +b.dataset.down; d.order.splice(i + 1, 0, d.order.splice(i, 1)[0]); }); }); });
    box.querySelectorAll('[data-star]').forEach(function (b) { b.addEventListener('click', function () { edit(function (d) { d.hero = d.order[+b.dataset.star]; }); }); });
    box.querySelectorAll('[data-drop]').forEach(function (b) {
      b.addEventListener('click', function () { edit(function (d) { var gone = d.order.splice(+b.dataset.drop, 1)[0]; if (d.hero === gone) d.hero = null; }); });
    });
    var undo = box.querySelector('#phUndo');
    if (undo) undo.addEventListener('click', function () { draft = null; wirePicks(host, ctx); markTiles(host, ctx); });
    var save = box.querySelector('#phSave');
    if (save) save.addEventListener('click', function () {
      var d = draft, before = { hero: r.photo_hero || null, order: r.photo_order || [] }, after = { hero: d.hero || null, order: d.order.slice() };
      box.querySelectorAll('button').forEach(function (x) { x.disabled = true; });
      box.querySelector('#phMsg').textContent = 'Saving…';
      JP.save('properties', r, { photo_hero: after.hero, photo_order: after.order }, [{ field: 'photo_order', old_value: before, new_value: after }]).then(function () {
        draft = null; return JP.reload();
      }, function (e) {
        if (draft) draft.msg = e.message;
        var m = global.document.getElementById('phMsg');
        if (m) m.textContent = e.message;
        if (!e.conflict) global.document.querySelectorAll('#phPicks button').forEach(function (x) { x.disabled = false; });
      });
    });
  }

  /* the tiles' star and Pick buttons follow the picks */
  function markTiles(host, ctx) {
    var p = picks(ctx.row);
    host.querySelectorAll('[data-ph]').forEach(function (el) {
      var path = el.dataset.ph, hero = p.hero === path, picked = p.order.indexOf(path) !== -1;
      el.classList.toggle('hero', hero);
      var h = el.querySelector('[data-hero]'), k = el.querySelector('[data-pick]');
      if (h) { h.setAttribute('aria-pressed', String(hero)); h.classList.toggle('primary', hero); }
      if (k) { k.setAttribute('aria-pressed', String(picked)); k.textContent = picked ? 'Picked' : 'Pick'; }
    });
  }

  /* what an agent gets: the finished sets alone (Selects and Finals, or Edits while there are no Finals), never raw, PS or staged ones */
  function finished(sets) {
    var counts = {}; (sets || []).forEach(function (s) { counts[s.key] = s.count; });
    var use = global.GVC_DRIVE_RULES.usablePhotos(counts).list;
    return (sets || []).filter(function (s) { return use.indexOf(s.key) !== -1 || (s.key === 'loose' && !use.length); });
  }
  function grid(host, ctx, sets) {
    var body = host.querySelector('#phBody'), esc = ctx.esc;
    if (ctx.slim && sets) { sets = finished(sets); if (!sets.length) { body.innerHTML = '<p class="soft">No finished photos yet.</p>'; return; } }
    if (!sets) { body.innerHTML = '<p class="soft">No Photos folder found.</p>'; return; }
    if (!sets.length) { body.innerHTML = '<p class="soft">The Photos folder has no Edits, Finals or Selects folder yet.</p>'; return; }
    if (!sets.some(function (s) { return s.key === setKey; })) {
      var counts = {};
      sets.forEach(function (s) { counts[s.key] = s.count; });
      var withPhotos = sets.filter(function (s) { return s.key !== 'raw' && s.count > 0; });
      setKey = global.GVC_DRIVE_RULES.usablePhotos(counts).first || (withPhotos[0] || sets.filter(function (s) { return s.key !== 'raw'; }).concat(sets)[0]).key;
    }
    var seg = '<div class="phs seg" role="group" aria-label="Photo set">' + sets.map(function (s) {
      return s.key === 'raw' ? '<span class="phraw">Raw<span class="n">' + s.count + '</span></span>'
        : '<button type="button" data-set="' + s.key + '" aria-pressed="' + (s.key === setKey) + '">' + esc(s.label) + '<span class="n">' + s.count + '</span></button>';
    }).join('') + '</div>';
    var cur = sets.filter(function (s) { return s.key === setKey; })[0];
    if (cur.key === 'raw') { body.innerHTML = seg + '<p class="soft">Raw photos are counted, never opened.</p>'; return; }
    body.innerHTML = seg + '<div class="phg" id="phGrid"><p class="soft skel-wait" data-reading>Reading the photos…</p></div><button class="linkq" type="button" id="phMore" aria-controls="phGrid" hidden></button>';
    body.querySelectorAll('[data-set]').forEach(function (b) {
      b.addEventListener('click', function () { setKey = b.dataset.set; every = false; grid(host, ctx, sets); var now = body.querySelector('[data-set="' + setKey + '"]'); if (now) now.focus(); });
    });
    var edited = sets.filter(function (s) { return s.key === 'edits'; })[0];   // a staged photo's original
    Promise.all([listing(ctx, cur.path), cur.key === 'staged' && edited ? listing(ctx, edited.path).catch(function () { return []; }) : Promise.resolve([])]).then(function (xs) {
      var g = host.querySelector('#phGrid');
      if (!g) return;
      var p = picks(ctx.row);
      number(cur.path, xs[0]);
      if (edited && cur.key === 'staged') number(edited.path, xs[1]);
      var shown = function (at) { return function (e) { return e.kind === 'file' && IMG.test(e.name) && !global.GVC_DRIVE_RULES.of(ctx.row).privateName(at + '/' + e.name); }; };
      var files = xs[0].filter(shown(cur.path)), held = xs[0].filter(function (e) { return e.kind === 'file' && IMG.test(e.name); }).length - files.length;
      if (held) body.querySelector('#phMore').insertAdjacentHTML('afterend', '<p class="soft" data-ph-held>' + held + ' more here, not shown: ' + (held === 1 ? 'its name looks' : 'their names look') + ' private.</p>');
      if (!files.length && held) { g.innerHTML = ''; return; }
      if (!files.length) { g.innerHTML = '<p class="soft">No JPG, PNG or WebP photos in this folder.</p>'; return; }
      var originals = {};
      xs[1].filter(shown(edited && edited.path)).forEach(function (e) { originals[e.name.replace(/\.[^.]+$/, '').toLowerCase()] = edited.path + '/' + e.name; });
      g.innerHTML = files.map(function (f) {
        var path = cur.path + '/' + f.name, orig = originals[f.name.replace(/\.[^.]+$/, '').toLowerCase()];
        return orig ? '<div class="pair">' + tile(path, ctx, p) + tile(orig, ctx, p) + '</div>' : tile(path, ctx, p);
      }).join('');
      // the first nine, then the rest in place; one still hidden is not read from Drive
      var rest = [].slice.call(g.children, FIRST), more = body.querySelector('#phMore');
      var lay = function () { rest.forEach(function (el) { el.hidden = !every; }); more.textContent = every ? 'The first ' + FIRST : rest.length + ' more'; more.setAttribute('aria-expanded', String(every)); };
      if (rest.length) { more.hidden = false; lay(); more.addEventListener('click', function () { every = !every; lay(); }); }
      g.querySelectorAll('[data-hero]').forEach(function (b) {
        b.addEventListener('click', function () {
          var q = picks(ctx.row); draft = { hero: q.hero === b.dataset.hero ? null : b.dataset.hero, order: q.order.slice(), msg: '' };
          wirePicks(host, ctx); markTiles(host, ctx);
        });
      });
      g.querySelectorAll('[data-pick]').forEach(function (b) {
        b.addEventListener('click', function () {
          var q = picks(ctx.row), order = q.order.slice(), i = order.indexOf(b.dataset.pick);
          if (i === -1) order.push(b.dataset.pick); else order.splice(i, 1);
          draft = { hero: q.hero, order: order, msg: '' };
          wirePicks(host, ctx); markTiles(host, ctx);
        });
      });
      var tiles = g.querySelectorAll('[data-ph]');
      if (typeof global.IntersectionObserver !== 'function') { tiles.forEach(function (t) { want(t.dataset.ph); }); return; }
      var io = new global.IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.isIntersecting) { io.unobserve(e.target); want(e.target.dataset.ph); } });
      }, { rootMargin: '200px' });
      tiles.forEach(function (t) { if (thumbs[t.dataset.ph]) paintTile(t.dataset.ph); else io.observe(t); });
    }, function (e) {
      var g = host.querySelector('#phGrid');
      if (g) g.innerHTML = '<p class="fmsg" role="alert">' + esc(e.timeout ? JP.drive.FAIL : e.message) + '</p>';
    });
  }

  function wire(host, ctx) {
    ctxNow = ctx;
    wirePicks(host, ctx);
    if (JP.drive.mode(ctx) !== 'live') return;
    JP.drive.folder(ctx).then(function (x) {
      grid(host, ctx, setsOf(x.tree));
      checkMissing(ctx, host);
    }, function (e) {
      var b = host.querySelector('#phBody');
      if (b) b.innerHTML = '<p class="fmsg" role="alert">' + ctx.esc(e.timeout ? JP.drive.FAIL : e.message) + '</p>';
    });
  }

  JP.photos = { any: any, selectsOnly: selectsOnly, html: html, wire: wire, setsOf: setsOf, count: count, across: across, small: small };
})(window);
