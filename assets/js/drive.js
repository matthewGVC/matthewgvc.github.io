/* ============================================================
   DRIVE — the workspace's window onto the team's shared drives (plan D4, §9).

   Read over the web through Google (overhaul 9, assets/js/drive-web.js, loaded
   before this file): anyone signed in with Google on their GVC email reads
   "Shared drives" read-only, on any computer or phone. Connecting is a Google
   sign-in. The old way, picking this computer's G:\Shared drives folder, is
   gone (Matt, 11-04); the desktop helper still reads G: on its own.

     await GVC_DRIVE.state()      'connected' | 'needs-click' | 'not-connected' | 'error'
     await GVC_DRIVE.connect()    signs in with Google, asking for Drive (the page changes)
     await GVC_DRIVE.reconnect()  the same, from a click
     await GVC_DRIVE.list('GVC - New York/ACTIVE LISTINGS & DEALS')
                                  → [{name, kind: 'file' | 'directory'}]
     await GVC_DRIVE.readJobFile(jobFolder, 'Photos/Edited/a.jpg', {timeoutMs})
                                  → File, once its first byte arrives. Refused by GVC_DRIVE_RULES before any
                                    handle inside the job is opened.
     await GVC_DRIVE.pathOfLink('https://drive.google.com/drive/folders/…')
                                  → 'GVC - New York/…', the folder a pasted Drive link points at
     await GVC_DRIVE.tree(jobFolder, { depth: 3, timeoutMs })
                                  → the job folder as GVC_HEALTH's tree: readable folders to `depth` levels
                                    (files with size and modified), the details doc and other loose top
                                    files by name only (never opened), paperwork folders as one skipped
                                    line, paperwork files and unreadable folders only counted
                                    (GVC_DRIVE_RULES.jobTree). A folder that is gone → { broken: true }.
     await GVC_DRIVE.listJob(jobFolder, 'Photos/Edited', { timeoutMs })
                                  → [{ name, kind, size, modified, url, thumb }] of one readable folder, by name (a folder in it: more, not read);
                                    anything GVC_DRIVE_RULES.allowedInJob refuses is left out.

     await GVC_DRIVE.listFinishes(devFolder, '0 - Approved Assets/Finishes', { timeoutMs })
                                  → [{ name, kind, size, modified, url }]: the finish sheets at the top of
                                    one folder of a development (GVC_DRIVE_RULES.finishFile: PDFs only).
                                    A folder that isn't there → [].

   Paths are relative to Shared drives\, with "/" or "\".
   Needs assets/js/drive-rules.js loaded first.
   ============================================================ */
(function (global) {
  'use strict';

  var RULES = global.GVC_DRIVE_RULES;
  function WEB() { return global.GVC_DRIVE_WEB; }

  // the old G: folder picker kept its folder in this browser's storage: clear it once
  try { if (global.indexedDB) global.indexedDB.deleteDatabase('gvc-drive'); } catch (e) { /* nothing kept */ }

  function web() { return WEB() ? WEB().active() : Promise.resolve(false); }

  /* 'not-connected' when this person isn't signed in with Google on a GVC email
     (signed in another way, or signed out): Connect Drive is that sign-in */
  function state() {
    return web().then(function (on) { return on ? WEB().state() : 'not-connected'; }, function () { return 'error'; });
  }
  function connect() {
    if (!WEB()) return Promise.reject(new Error('Drive isn\'t available on this page.'));
    return WEB().connect();
  }
  function reconnect() {
    return connect().then(function () { return true; }, function () { return false; });
  }

  /* 'GVC - New York/Building Information' → [rootHandle, ['GVC - New York', 'Building Information']] */
  function locate(path) {
    var r = RULES.rel(path);
    if (r === null) return Promise.reject(new Error('That path isn\'t allowed.'));
    var parts = r ? r.split('/') : [];
    return web().then(function (on) {
      if (!on) throw new Error('Drive isn\'t connected. Sign in with Google to read it.');
      return WEB().root().then(function (root) { return [root, parts]; });
    });
  }

  function walk(dir, parts) {
    return parts.reduce(function (p, name) {
      return p.then(function (d) { return d.getDirectoryHandle(name); });
    }, Promise.resolve(dir));
  }

  function list(path) {
    return locate(path).then(function (x) { return walk(x[0], x[1]); }).then(function (d) {
      var out = [], it = d.values();
      function next() {
        return it.next().then(function (r) {
          if (r.done) return out.sort(function (a, b) { return a.name.localeCompare(b.name); });
          out.push({ name: r.value.name, kind: r.value.kind });
          return next();
        });
      }
      return next();
    });
  }

  /* p, or a rejection after ms; the timer is cleared either way */
  function withTimeout(p, ms, message) {
    var timer;
    var limit = new Promise(function (_, rej) { timer = setTimeout(function () { rej(new Error(message)); }, ms); });
    return Promise.race([p, limit]).then(
      function (v) { clearTimeout(timer); return v; },
      function (e) { clearTimeout(timer); throw e; });
  }

  /* Returns the File once its first byte arrives: proof Drive is serving it,
     without pulling a whole film into memory. The caller reads the rest. */
  function readJobFile(jobFolder, inside, opts) {
    var R = RULES.of((opts && opts.home) || jobFolder);
    if (!R.allowedInJob(inside)) return Promise.reject(new Error('Not allowed: the workspace only reads Floorplan, Photos and Marketing folders and the details doc.'));
    if (RULES.rel(jobFolder) === null) return Promise.reject(new Error('That path isn\'t allowed.'));
    var ms = (opts && opts.timeoutMs) || 20000;
    var parts = RULES.rel(inside).split('/'), file = parts.pop();
    var read = locate(jobFolder).then(function (x) { return walk(x[0], x[1].concat(parts)); })
      .then(function (d) { return d.getFileHandle(file); })
      .then(function (h) { return h.getFile(); })
      .then(function (f) { return f.slice(0, 1).arrayBuffer().then(function () { return f; }); });
    return withTimeout(read, ms, 'Drive hasn\'t downloaded this file yet. Open it once in Google Drive, then try again.');
  }

  var SLOW = "Drive hasn't downloaded this yet.";
  function byName(a, b) { return a.name.localeCompare(b.name); }

  /* every handle in a folder; each step may wait at most ms */
  function entries(dir, ms) {
    var out = [], it = dir.values();
    function next() {
      return withTimeout(it.next(), ms, SLOW).then(function (r) {
        if (r.done) return out;
        out.push(r.value);
        return next();
      });
    }
    return next();
  }
  /* size and date of an allowed file; a file Drive won't serve in time just has none */
  function fileNode(h, ms) {
    // Drive through Google already knows size and date: no download for them. Its date is
    // Google's modifiedTime, another clock than G:'s file date (clock: 'google', see GVC_STALE)
    if (h.meta) return Promise.resolve(Object.assign(h.meta.modified ? { name: h.name, kind: 'file', size: h.meta.size, modified: new Date(h.meta.modified).toISOString(), clock: 'google' } : { name: h.name, kind: 'file' },
      h.url ? { url: h.url } : {}, h.meta.thumb ? { thumb: h.meta.thumb } : {}, h.meta.created ? { created: h.meta.created } : {}));   // its real Drive link, and Google's small copy (shown only where GVC_DRIVE_RULES.showable says)
    return withTimeout(h.getFile(), ms, SLOW).then(function (f) {
      return { name: h.name, kind: 'file', size: f.size, modified: new Date(f.lastModified).toISOString() };
    }, function () { return { name: h.name, kind: 'file' }; });
  }

  /* raw photo sets ("1 Raw", "Raw", "Raws": GVC_DRIVE_RULES.photoSet) are counted by name, never read
     (like the helper's scan) */
  function noRead(g) { return RULES.photoSet(g) === 'raw'; }

  /* what the rules refuse below the top is counted on its folder, and no more */
  function count(node, h) { var k = h.kind === 'directory' ? 'heldDirs' : 'held'; node[k] = (node[k] || 0) + 1; }

  /* the walk under a job folder's handle; every name passes the rules before
     its handle is opened, and a paperwork folder at any depth is never listed
     (exposed as _treeOf for tests) */
  function treeOf(root, opts) {
    var R = RULES.of(opts && opts.home);
    var depth = (opts && opts.depth) || 3, ms = (opts && opts.timeoutMs) || 20000;
    var top = { name: root.name, kind: 'directory', children: [], looseCount: 0, otherCount: 0 };
    if (root.url) top.url = root.url;
    var papers = [];
    function paperAt(h, dir, where) { if (!opts || !opts.papers) return; var url = h.joined ? dir.url : h.url; if (url) papers.push({ kind: RULES.paperKind(h.name), url: url, in: where, name: h.name }); }   // two folders read as one: the link is the folder they are both in
    function walkDir(dir, segs, left, node) {
      return entries(dir, ms).then(function (hs) {
        return Promise.all(hs.map(function (h) {
          var path = segs.concat(h.name);
          if (h.kind !== 'directory' && RULES.isJunk(h.name)) return null;   // sidecars, Thumbs.db: never opened
          if (!segs.length) {
            var paper = R.isPaperwork(h.name);
            if (h.kind === 'directory') {
              if (paper) { paperAt(h, dir, ''); return { name: h.name, kind: 'directory', skipped: true }; }
              if (!R.allowedInJob(h.name)) { top.otherCount++; return null; }
            } else {
              if (paper) { top.looseCount++; return null; }
              if (!R.allowedInJob(h.name)) return { name: h.name, kind: 'file' };   // loose: named, never opened
            }
          } else if (!R.allowedInJob(path.join('/')) || (h.kind === 'directory' && R.isPaperwork(h.name))) {
            if (segs.length === 1 && h.kind === 'directory' && RULES.isDealFolder(segs[0]) && R.isPaperwork(h.name)) paperAt(h, dir, segs[0]);   // "2026 Sale/Offers"
            count(node, h); return null;
          }   // "Marketing/Docs": never listed, never opened
          if (h.kind !== 'directory') {
            if (segs.some(noRead)) return { name: h.name, kind: 'file' };
            return fileNode(h, ms);
          }
          var d = { name: h.name, kind: 'directory', children: [] };
          if (h.url) d.url = h.url;
          if (left <= 1) { d.more = true; return d; }
          return walkDir(h, path, left - 1, d);
        })).then(function (kids) {
          node.children = kids.filter(Boolean).sort(byName);
          return node;
        });
      });
    }
    return walkDir(root, [], depth, top).then(function (t) {
      t.papers = papers.sort(function (a, b) { return a.in.localeCompare(b.in) || a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name) || a.url.localeCompare(b.url); });   // the name is for the order alone: jobTree leaves it behind
      return R.jobTree(t);
    });
  }

  function tree(jobFolder, opts) {
    if (RULES.rel(jobFolder) === null) return Promise.reject(new Error("That path isn't allowed."));
    var parts = RULES.rel(jobFolder).split('/');
    return locate(jobFolder).then(function (x) { return walk(x[0], x[1]); }).then(function (d) {
      return treeOf(d, Object.assign({}, opts, { home: (opts && opts.home) || jobFolder }));
    }, function (e) {
      if (e && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) return { name: parts[parts.length - 1], kind: 'directory', broken: true };
      throw e;
    });
  }

  /* one readable folder's entries (exposed as _listOf for tests) */
  function listOf(root, sub, opts) {
    var ms = (opts && opts.timeoutMs) || 20000, r = RULES.rel(sub), R = RULES.of(opts && opts.home), held = {};
    if (!r || !R.allowedInJob(r) || r.split('/').some(R.isPaperwork)) return Promise.reject(new Error('Not allowed: the workspace only reads Floorplan, Photos and Marketing folders and the details doc.'));
    return walk(root, r.split('/')).then(function (d) { return entries(d, ms); }).then(function (hs) {
      return Promise.all(hs.map(function (h) {
        if (h.kind !== 'directory' && RULES.isJunk(h.name)) return null;
        if (!R.allowedInJob(r + '/' + h.name) || (h.kind === 'directory' && R.isPaperwork(h.name))) { count(held, h); return null; }
        return h.kind === 'directory' ? Object.assign({ name: h.name, kind: 'directory', more: true }, h.url ? { url: h.url } : {}) : fileNode(h, ms);
      }));
    }).then(function (xs) { return Object.assign(xs.filter(Boolean).sort(byName), held); });   // the list carries its own counts: held, heldDirs
  }

  function listJob(jobFolder, sub, opts) {
    if (RULES.rel(jobFolder) === null) return Promise.reject(new Error("That path isn't allowed."));
    opts = Object.assign({}, opts, { home: (opts && opts.home) || jobFolder });
    if (!RULES.of(opts.home).allowedInJob(sub)) return Promise.reject(new Error('Not allowed: the workspace only reads Floorplan, Photos and Marketing folders and the details doc.'));
    return locate(jobFolder).then(function (x) { return walk(x[0], x[1]); }).then(function (d) { return listOf(d, sub, opts); });
  }

  /* one piece's own folder exactly as it is in Drive, for the person who says which files there are current (job-page/add-files.js).
     spec: { folder: a test for its name, held: (name) → null | why it is left alone }. Found where the desktop app finds it
     (helper/pdf/piece-folder.js): the job's top, then its old Marketing. A file that is held is only counted: its name never leaves here.
     → { state: 'one', id, name, url, jobUrl, files: [{ id, name, url, thumb, created, modified, size }], held: { private, other }, loose, also }
                                                     also: the old Marketing folder's name when it has one too; the top one is used, as the app does
       { state: 'none', jobUrl }                     no such folder
       { state: 'inside', names, jobUrl }            only inside a year's folder, where nothing is filed
       { state: 'several', names, jobUrl }           two side by side that could be it, or two whose names differ only by a space at the end
     (exposed as _pieceOf for tests) */
  function pieceOf(job, spec, opts) {
    var ms = (opts && opts.timeoutMs) || 20000, isDir = function (h) { return h.kind === 'directory'; };
    var fits = function (h) { return isDir(h) && spec.folder.test(h.name.trim()); };
    return entries(job, ms).then(function (top) {
      var out = function (o) { o.jobUrl = job.url || null; return o; };
      var old = top.filter(function (h) { return isDir(h) && /^marketing$/i.test(h.name.trim()); });
      var years = top.filter(function (h) { return isDir(h) && /^20\d\d\b/.test(h.name); });
      var look = function (hs) { return Promise.all(hs.map(function (d) { return entries(d, ms).then(function (xs) { return xs.filter(fits).map(function (h) { return { h: h, name: d.name + ', ' + h.name }; }); }); })).then(function (x) { return [].concat.apply([], x); }); };
      return look(old).then(function (inOld) {
        var all = top.filter(fits).map(function (h) { return { h: h, name: h.name }; }), also = all.length && inOld.length ? inOld[0].name.replace(/, [^,]*$/, '') : null;
        if (!all.length) all = inOld;
        var names = all.map(function (x) { return x.name; });
        if (!all.length) return look(years).then(function (ys) { return out(ys.length ? { state: 'inside', names: ys.map(function (x) { return x.name; }) } : { state: 'none' }); });
        if (all.length > 1 || all[0].h.joined || (all === inOld && old.some(function (d) { return d.joined; })) || job.joined) return out({ state: 'several', names: names });
        var dir = all[0].h;
        return entries(dir, ms).then(function (hs) {
          var held = { private: 0, other: 0 }, files = [];
          hs.forEach(function (h) {
            if (isDir(h)) return;
            var why = spec.held(h.name), m = h.meta || {};
            if (why) { if (why in held) held[why]++; return; }
            files.push({ id: h.id, name: h.name, url: h.url || null, thumb: m.thumb && RULES.thumbOk(m.thumb) ? m.thumb : null, created: m.created || null, modified: m.modified || null, size: m.size == null ? null : m.size });
          });
          var loose = top.filter(function (h) { return !isDir(h) && spec.loose && !spec.held(h.name) && spec.loose(h.name); }).length;
          return out({ state: 'one', id: dir.id, name: all[0].name, url: dir.url || null, files: files, held: held, loose: loose, also: also });
        });
      });
    });
  }
  function pieceFolder(jobFolder, spec, opts) {
    if (RULES.rel(jobFolder) === null) return Promise.reject(new Error("That path isn't allowed."));
    return locate(jobFolder).then(function (x) { return walk(x[0], x[1]); }).then(function (d) { return pieceOf(d, spec, opts); });
  }

  function listFinishes(devFolder, sub, opts) {
    var ms = (opts && opts.timeoutMs) || 20000, r = RULES.rel(sub);
    if (RULES.rel(devFolder) === null || r === null) return Promise.reject(new Error("That path isn't allowed."));
    return locate(devFolder).then(function (x) { return walk(x[0], x[1].concat(r ? r.split('/') : [])); }).then(function (d) {
      return entries(d, ms);
    }).then(function (hs) {
      return Promise.all(hs.map(function (h) {
        return h.kind === 'file' && RULES.finishFile((r ? r + '/' : '') + h.name) ? fileNode(h, ms) : null;
      }));
    }, function (e) {
      if (e && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) return [];
      throw e;
    }).then(function (xs) { return xs.filter(Boolean).sort(byName); });
  }

  /* a pasted Drive folder link → its path under Shared drives, or a plain reason it can't be used */
  function pathOfLink(link) {
    var m = String(link || '').match(/\/folders\/([A-Za-z0-9_-]{10,})/) || String(link || '').match(/[?&]id=([A-Za-z0-9_-]{10,})/);
    if (!m) return Promise.reject(new Error('That isn\'t a Google Drive folder link.'));
    return web().then(function (on) {
      if (!on) throw new Error('Drive isn\'t connected. Sign in with Google to read it.');
      return WEB().pathOf(m[1]);
    }).then(function (p) {
      if (RULES.rel(p) === null) throw new Error('That folder isn\'t one the workspace may link.');
      return p;
    });
  }

  global.GVC_DRIVE = {
    state: state, connect: connect, reconnect: reconnect,
    list: list, readJobFile: readJobFile, pathOfLink: pathOfLink, tree: tree, listJob: listJob, listFinishes: listFinishes, pieceFolder: pieceFolder,
    _withTimeout: withTimeout, _treeOf: treeOf, _listOf: listOf, _pieceOf: pieceOf   // for tests
  };
})(window);
