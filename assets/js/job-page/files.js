/* ============================================================
   JOB PAGE: the files in a job's folder, inside the Folder card (folder.js draws the card and reads the folder).

     GVC_JP.files.html(tree, ctx)         the find box (more than 12 files) and the folders, all shut to begin with
     GVC_JP.files.wire(host, ctx, tree)   opening a folder, finding a file, Open, Copy link, the small pictures

   A folder opened lists its files newest first, 12 at a time. Only what GVC_DRIVE_RULES.showable allows is ever named, found or
   pictured; the rest of a folder is a count and a way to it in Drive. A folder read only in part is read when it is opened.
   What is open, how far down, and what is typed are kept here, outside what is drawn, so a redraw of the page loses none of it.
   The pictures are Google's own small copies (drive-web.js) and their links run out: the first that fails reads the folder once
   more, at most every ten minutes, and after that a plain icon stands in.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var STEP = 12, AGAIN_MS = 10 * 60 * 1000;
  var kept = {};   // drive_folder → what this page remembers about its folder
  var RULES = function () { return global.GVC_DRIVE_RULES; };

  function st(ctx) {
    var k = ctx.row.drive_folder;
    return kept[k] || (kept[k] = { q: '', shown: STEP, open: {}, n: {}, lists: {}, bad: {}, asking: {}, noPic: {}, again: 0, typed: 0 });
  }
  function kids(S, path, node) { return S.lists[path] || node.children || []; }
  function isDir(c) { return c.kind === 'directory'; }
  function unread(S, path, d) { return !!d.more && !S.lists[path]; }
  function newest(a, b) {
    var x = Date.parse(a.f.modified) || 0, y = Date.parse(b.f.modified) || 0;
    return y - x || a.f.name.localeCompare(b.f.name, undefined, { numeric: true });
  }
  /* every folder and file under node: fn(entry, path) */
  function walk(S, node, path, fn) {
    kids(S, path, node).forEach(function (c) {
      if (c.skipped) return;
      var p = path ? path + '/' + c.name : c.name;
      fn(c, p);
      if (isDir(c)) walk(S, c, p, fn);
    });
  }
  function all(S, tree) {
    var files = [], shut = 0;
    walk(S, tree, '', function (c, p) {
      if (isDir(c)) { if (unread(S, p, c)) shut++; } else if (RULES().showable(p)) files.push({ f: c, p: p });
    });
    return { files: files.sort(newest), unread: shut };
  }
  function count(S, d, path) {
    var n = 0, last = 0, part = unread(S, path, d);
    walk(S, d, path, function (c, p) {
      if (isDir(c)) { part = part || unread(S, p, c); return; }
      n++; last = Math.max(last, Date.parse(c.modified) || 0);
    });
    if (part && !n) return 'open to read';
    return n + (part ? '+' : '') + ' file' + (n === 1 && !part ? '' : 's') + (last ? ' · newest ' + JP.drive.day(last) : '');
  }

  function row(x, ctx, S, where) {
    var esc = ctx.esc, f = x.f, url = f.url || '', shot = /\.(mp4|mov|m4v|jpe?g|png|webp|gif|hei[cf]|tiff?|dng)$/i.test(f.name);
    var pic = f.thumb && !S.noPic[f.thumb] ? '<img src="' + esc(f.thumb.replace(/=s\d+[^=]*$/, '') + '=s160') + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-ff-pic="' + esc(f.thumb) + '">' : ctx.I(shot ? 'photo' : 'file');
    var said = [JP.drive.day(f.modified), /(^|\/)floor ?plans?\/design\//i.test(x.p) ? 'Reference' : '', where ? x.p.split('/').slice(0, -1).join(', ') : ''].filter(Boolean).join(' · ');
    return '<li class="ff"><span class="ff-pic">' + pic + '</span><span class="ff-t"><span class="ff-n">' + esc(f.name) + '</span>' + (said ? '<span class="ff-k">' + esc(said) + '</span>' : '') + '</span>' +
      (url ? '<span class="ff-b"><a class="b sm" href="' + esc(global.GVC_PROPS && global.GVC_PROPS.asMe ? global.GVC_PROPS.asMe(url) : url) + '" target="_blank" rel="noopener" aria-label="Open ' + esc(f.name) + '">' + ctx.I('arrow') + 'Open</a>' +
        '<button class="b sm" type="button" data-ff-copy="' + esc(url) + '" aria-label="Copy link to ' + esc(f.name) + '">' + ctx.I('copy') + 'Copy link</button></span>' : '') + '</li>';
  }
  function rows(list, max, ctx, S, more, where) {
    var left = list.length - max;
    return (list.length ? '<ul class="ffs">' + list.slice(0, max).map(function (x) { return row(x, ctx, S, where); }).join('') + '</ul>' : '') +
      (left > 0 ? '<button class="b sm ff-more" type="button" ' + more + '>' + left + ' more</button>' : '');
  }
  function inside(d, path, ctx, S) {
    var esc = ctx.esc;
    if (S.bad[path]) return '<p class="fmsg" role="alert">' + esc(S.bad[path]) + '</p><button class="b sm" type="button" data-ff-again="' + esc(path) + '">Try again</button>';
    if (unread(S, path, d)) return '<p class="soft" data-ff-reading>Reading the folder…</p>';
    var here = kids(S, path, d), named = [], held = 0;
    here.forEach(function (c) { if (isDir(c)) return; var p = path + '/' + c.name; if (RULES().showable(p)) named.push({ f: c, p: p }); else held++; });
    var url = d.url ? ' <a class="link" href="' + esc(global.GVC_PROPS && global.GVC_PROPS.asMe ? global.GVC_PROPS.asMe(d.url) : d.url) + '" target="_blank" rel="noopener" aria-label="Open ' + esc(d.name) + ' in Drive">Open in Drive</a>' : '';
    return folders(d, path, ctx, S) + rows(named.sort(newest), S.n[path] || STEP, ctx, S, 'data-ff-more="' + esc(path) + '"') +
      (held ? '<p class="troff">' + held + (named.length ? ' more' : ' file' + (held === 1 ? '' : 's')) + ' here, not shown.' + url + '</p>' : '') +
      (here.length ? '' : '<p class="troff">Nothing in it.</p>');
  }
  function folders(node, path, ctx, S) {
    return kids(S, path, node).filter(function (c) { return isDir(c) && !c.skipped; }).map(function (d) {
      var p = path ? path + '/' + d.name : d.name, open = !!S.open[p];
      return '<details class="trd" data-ff-dir="' + ctx.esc(p) + '"' + (open ? ' open' : '') + '><summary><span class="x">' + ctx.esc(d.name) + '\\</span><span class="k">' + ctx.esc(count(S, d, p)) + '</span></summary>' +
        '<div class="tri">' + (open ? inside(d, p, ctx, S) : '') + '</div></details>';
    }).join('');
  }
  function words(q) { return q.toLowerCase().split(/\s+/).filter(Boolean); }
  function found(S, tree) {
    var w = words(S.q), a = all(S, tree);
    a.files = a.files.filter(function (x) { var t = x.p.toLowerCase(); return w.every(function (k) { return t.indexOf(k) !== -1; }); });
    return a;
  }
  function list(tree, ctx, S) {
    if (!words(S.q).length) return '<div class="tree">' + folders(tree, '', ctx, S) + '</div>';
    return rows(found(S, tree).files, S.shown, ctx, S, 'data-ff-next', true);
  }
  function said(tree, S) {
    if (!words(S.q).length) return '';
    var a = found(S, tree), n = a.files.length;
    return (n ? n + ' file' + (n === 1 ? '' : 's') + ' found.' : 'No file found.') +
      (a.unread ? ' ' + a.unread + ' folder' + (a.unread === 1 ? ' isn\'t' : 's aren\'t') + ' read yet: open ' + (a.unread === 1 ? 'it' : 'them') + ' to look there too.' : '');
  }
  function html(tree, ctx) {
    var S = st(ctx), box = S.q || all(S, tree).files.length > STEP;
    return (box ? '<input class="inp ff-q" type="search" data-ff-q autocomplete="off" placeholder="Find a file" aria-label="Find a file in this folder" value="' + ctx.esc(S.q) + '">' : '') +
      '<p class="fnote" data-ff-said role="status">' + ctx.esc(said(tree, S)) + '</p><div data-ff-list>' + list(tree, ctx, S) + '</div>';
  }

  function wire(host, ctx, tree) {
    var S = st(ctx), area = host.querySelector('[data-ff-list]'), box = host.querySelector('[data-ff-q]'), line = host.querySelector('[data-ff-said]'), msg = document.getElementById('folderMsg');
    if (!area) return;
    var nodeAt = function (path) {
      var node = tree, at = '';
      path.split('/').forEach(function (n) { node = node && kids(S, at, node).filter(function (c) { return isDir(c) && c.name === n; })[0]; at = at ? at + '/' + n : n; });
      return node;
    };
    var dirAt = function (path) { return Array.prototype.filter.call(area.querySelectorAll('[data-ff-dir]'), function (d) { return d.getAttribute('data-ff-dir') === path; })[0]; };
    var paint = function () { area.innerHTML = list(tree, ctx, S); line.textContent = said(tree, S); };
    var fill = function (path) {
      var d = dirAt(path), node = nodeAt(path);
      if (!d || !node) return;
      d.querySelector('.tri').innerHTML = inside(node, path, ctx, S);
      d.querySelector('summary .k').textContent = count(S, node, path);
    };
    var read = function (path) {
      if (S.asking[path]) return;
      delete S.bad[path];
      S.asking[path] = JP.drive.timed(global.GVC_DRIVE.listJob(ctx.row.drive_folder, path, { timeoutMs: JP.drive.ms() })).then(function (xs) {
        S.lists[path] = xs.map(function (x) { return !isDir(x) && !(x.thumb && RULES().showable(path + '/' + x.name) && RULES().thumbOk(x.thumb)) ? Object.assign({}, x, { thumb: null }) : x; });
      }, function (e) { S.bad[path] = e.timeout ? JP.drive.FAIL : (e.message || 'Couldn\'t read it.'); }).then(function () {
        delete S.asking[path];
        // a redraw while it was read put a new card here: that one is drawn from the same memory
        var now = document.querySelector('#folderBody [data-ff-list]');
        if (now && now !== area && now.__ff) now.__ff(path); else fill(path);
      });
    };
    area.__ff = fill;
    // toggle doesn't bubble, so it is caught on the way down; setting innerHTML with an open folder fires it too, and then nothing is new
    area.addEventListener('toggle', function (e) {
      var d = e.target, path = d.getAttribute && d.getAttribute('data-ff-dir');
      if (path == null) return;
      if (!d.open) { delete S.open[path]; return; }
      var node = nodeAt(path), was = S.open[path];
      S.open[path] = true;
      if (!was) fill(path);
      if (node && unread(S, path, node) && !S.bad[path]) read(path);
    }, true);
    area.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-ff-copy')) {
        JP.drive.copy(b.getAttribute('data-ff-copy'), 'Copied the Drive link. It opens for people on the team\'s Drive.', msg, b).then(function () { if (msg) JP.drive.msgs.folder = msg.textContent; });
        return;
      }
      var path = b.getAttribute('data-ff-more'), at;
      if (path != null) {
        at = S.n[path] || STEP; S.n[path] = at + STEP; fill(path);
        land(dirAt(path).querySelectorAll(':scope > .tri > .ffs > .ff')[at]);
      } else if (b.hasAttribute('data-ff-next')) {
        at = S.shown; S.shown += STEP; paint(); land(area.querySelectorAll('.ff')[at]);
      } else if (b.hasAttribute('data-ff-again')) {
        path = b.getAttribute('data-ff-again'); read(path); fill(path);
        var s = dirAt(path).querySelector('summary'); if (s) s.focus();
      }
    });
    // the button that was pressed is gone: a keyboard goes on from the first file it brought
    function land(li) { var a = li && li.querySelector('a, button'); if (a) a.focus({ preventScroll: true }); }
    area.addEventListener('error', function (e) {
      var i = e.target, src = i.getAttribute && i.getAttribute('data-ff-pic');
      if (!src) return;
      S.noPic[src] = true;
      var span = i.parentNode; if (span) span.innerHTML = ctx.I('photo');
      if (Date.now() - S.again < AGAIN_MS || !global.GVC_DRIVE_WEB || !global.GVC_DRIVE_WEB.fresh) return;
      S.again = Date.now();
      global.GVC_DRIVE_WEB.fresh(); JP.drive.forget(ctx);
      JP.drive.folder(ctx).then(function (x) {
        if (x.tree.broken || !area.isConnected) return;
        var had = area.contains(document.activeElement);
        tree = x.tree; S.lists = {};
        if (!had) paint();   // someone is on one of its buttons: the icons stand until the next draw
        Object.keys(S.open).forEach(function (p) { var n = nodeAt(p); if (n && unread(S, p, n)) read(p); });
      }, function () { /* the icons stand */ });
    }, true);
    if (!box) return;
    box.addEventListener('input', function () { S.q = box.value; S.shown = STEP; S.typed = Date.now(); paint(); });
    if (Date.now() - S.typed < 4000 && document.activeElement === document.body) { box.focus({ preventScroll: true }); box.setSelectionRange(box.value.length, box.value.length); }   // the page was drawn again under someone typing
  }

  JP.files = { html: html, wire: wire };
})(window);
