/* ============================================================
   JOB PAGE: the files in a job's folder, inside the Folder card (folder.js draws the card and reads the folder).

     GVC_JP.files.html(tree, ctx)         the find box (more than 12 files) and the folders, all shut to begin with
     GVC_JP.files.wire(host, ctx, tree)   opening a folder, finding a file, Open, Copy link, the small pictures

   A folder opened lists its files newest first, 12 at a time. Only what GVC_DRIVE_RULES.showable allows is ever named, found or
   pictured, by the rules for this home (GVC_DRIVE_RULES.of); a folder with a private word in its name is only counted too; the rest of a folder is a count and a way to it in Drive. A folder read only in part is read when it is opened.
   A folder is known here by its key: its path, with a "/" inside a name swapped for a look-alike and a second folder of the same
   name numbered, since Drive allows both. Those can't be read further by path, so their unread parts are a link to Drive.
   What is open, how far down, and what is typed are kept here, outside what is drawn, so a redraw of the page loses none of it.
   The pictures are Google's own small copies (drive-web.js) and their links run out: the first that fails reads the folder once
   more, at most every ten minutes, and after that a plain icon stands in.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var STEP = 12, AGAIN_MS = 10 * 60 * 1000, RECONNECT = /needs one click/;
  var kept = {};   // drive_folder → what this page remembers about its folder
  var RULES = function () { return global.GVC_DRIVE_RULES; };

  function st(ctx) {
    var k = ctx.row.drive_folder;
    return kept[k] || (kept[k] = { R: RULES().of(ctx.row), q: '', shown: STEP, open: {}, n: {}, lists: {}, bad: {}, at: {}, asking: {}, noPic: {}, again: 0 });
  }
  function kids(S, key, node) { return S.lists[key] || node.children || []; }
  function isDir(c) { return c.kind === 'directory'; }
  function unread(S, key, d) { return !!d.more && !S.lists[key]; }
  /* the folders in a folder: { d, path, key, odd }, odd = its path can't find it again */
  function dirs(S, node, path, key) {
    var many = {}, seen = {}, up = S.at[key], list = kids(S, key, node).filter(function (c) { return isDir(c) && !c.skipped && S.R.folderShown((path ? path + '/' : '') + c.name); });
    list.forEach(function (d) { many[d.name] = (many[d.name] || 0) + 1; });
    return list.map(function (d) {
      var n = seen[d.name] = (seen[d.name] || 0) + 1, k = (key ? key + '/' : '') + d.name.replace(/\//g, '\u2215') + (n > 1 ? ' \u00d7' + n : '');
      return (S.at[k] = { d: d, path: (path ? path + '/' : '') + d.name, key: k, nth: many[d.name] > 1 ? n + ' of ' + many[d.name] : '', odd: !!(up && up.odd) || many[d.name] > 1 || d.name.indexOf('/') !== -1 });
    });
  }
  /* what the rules kept back before it got here, and the private folders in this one: { files, dirs } */
  function off(S, key, node, path) {
    var l = S.lists[key] || node;
    return { files: +l.held || 0, dirs: (+l.heldDirs || 0) + kids(S, key, node).filter(function (c) { return isDir(c) && !c.skipped && !S.R.folderShown((path ? path + '/' : '') + c.name); }).length };
  }
  function plural(n) { return n + ' file' + (n === 1 ? '' : 's'); }
  function newest(a, b) {
    var x = Date.parse(a.f.modified) || 0, y = Date.parse(b.f.modified) || 0;
    return y - x || a.f.name.localeCompare(b.f.name, undefined, { numeric: true });
  }
  /* every folder and file under node: fn(entry, path, a folder's own record) */
  function walk(S, node, path, key, fn) {
    kids(S, key, node).forEach(function (c) { if (!isDir(c)) fn(c, path ? path + '/' + c.name : c.name); });
    dirs(S, node, path, key).forEach(function (x) { fn(x.d, x.path, x); walk(S, x.d, x.path, x.key, fn); });
  }
  function all(S, tree) {
    var files = [], shut = 0;
    walk(S, tree, '', '', function (c, p, x) {
      if (x) { if (unread(S, x.key, c)) shut++; } else if (S.R.showable(p)) files.push({ f: c, p: p });
    });
    return { files: files.sort(newest), unread: shut };
  }
  function count(S, at) {
    var n = 0, held = off(S, at.key, at.d, at.path).files, last = 0, part = unread(S, at.key, at.d);
    walk(S, at.d, at.path, at.key, function (c, p, x) {
      if (x) { part = part || unread(S, x.key, c); held += off(S, x.key, c, p).files; return; }
      if (!S.R.showable(p)) { held++; return; }   // the line speaks of the files listed here, and no others
      n++; last = Math.max(last, Date.parse(c.modified) || 0);
    });
    if (!n) return part ? 'Open to see' : held ? plural(held) + ', only in Drive' : 'Nothing to show';
    return (part ? n + ' or more files' : plural(n)) + (last ? ' · newest ' + JP.drive.day(last) : '');
  }

  function row(x, ctx, S, where) {
    var esc = ctx.esc, f = x.f, url = f.url || '', shot = /\.(mp4|mov|m4v|jpe?g|png|webp|gif|hei[cf]|tiff?|dng)$/i.test(f.name);
    var pic = f.thumb && !S.noPic[f.thumb] ? '<img src="' + esc(f.thumb.replace(/=s\d+[^=]*$/, '') + '=s160') + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-ff-pic="' + esc(f.thumb) + '">' : ctx.I(shot ? 'photo' : 'file');
    var said = [JP.drive.day(f.modified), /(^|\/)floor ?plans?\/design\//i.test(x.p) ? 'Reference' : '', where ? x.p.split('/').slice(0, -1).join(', ') : ''].filter(Boolean).join(' · ');
    return '<li class="ff" data-raw><span class="ff-pic">' + pic + '</span><span class="ff-t"><span class="ff-n">' + esc(f.name) + '</span>' + (said ? '<span class="ff-k">' + esc(said) + '</span>' : '') + '</span>' +
      (url ? '<span class="ff-b"><a class="b sm" data-ff-open="' + esc(url) + '" href="' + esc(global.GVC_PROPS && global.GVC_PROPS.asMe ? global.GVC_PROPS.asMe(url) : url) + '" target="_blank" rel="noopener" aria-label="Open ' + esc(f.name) + '">' + ctx.I('arrow') + 'Open</a>' +
        '<button class="b sm" type="button" data-ff-copy="' + esc(url) + '" aria-label="Copy link to ' + esc(f.name) + '">' + ctx.I('copy') + 'Copy link</button></span>' : '') + '</li>';
  }
  function rows(list, max, ctx, S, more, where) {
    var left = list.length - max;
    return (list.length ? '<ul class="ffs">' + list.slice(0, max).map(function (x) { return row(x, ctx, S, where); }).join('') + '</ul>' : '') +
      (left > 0 ? '<button class="b sm ff-more" type="button" ' + more + '>' + left + ' more</button>' : '');
  }
  function inside(at, ctx, S) {
    var esc = ctx.esc, d = at.d, path = at.path, key = at.key;
    var url = d.url ? ' <a class="link" href="' + esc(global.GVC_PROPS && global.GVC_PROPS.asMe ? global.GVC_PROPS.asMe(d.url) : d.url) + '" target="_blank" rel="noopener" aria-label="Open ' + esc(d.name) + ' in Drive">Open in Drive</a>' : '';
    if (S.bad[key]) return '<p class="fmsg" role="alert">' + esc(S.bad[key]) + '</p>' + (RECONNECT.test(S.bad[key]) ? '<button class="b sm primary" type="button" data-connect-drive>Connect Drive</button> ' : '') + '<button class="b sm" type="button" data-ff-again="' + esc(key) + '">Try again</button>';
    if (unread(S, key, d)) return at.odd ? '<p class="troff">Not shown here.' + url + '</p>' : '<p class="soft" data-ff-reading>Reading the folder…</p>';
    var here = kids(S, key, d), named = [], held = 0;
    here.forEach(function (c) { if (isDir(c)) return; var p = path + '/' + c.name; if (S.R.showable(p)) named.push({ f: c, p: p }); else held++; });
    var more = off(S, key, d, path);
    held += more.files;
    var what = [held ? held + (named.length ? ' more' : ' file' + (held === 1 ? '' : 's')) : '', more.dirs ? more.dirs + ' folder' + (more.dirs === 1 ? '' : 's') : ''].filter(Boolean).join(' and ');
    return folders(d, path, key, ctx, S) + rows(named.sort(newest), S.n[key] || STEP, ctx, S, 'data-ff-more="' + esc(key) + '"') +
      (what ? '<p class="troff">' + what + ' here, not shown.' + url + '</p>' : '') +
      (here.length || what ? '' : '<p class="troff">Nothing to show here.' + url + '</p>');
  }
  function folders(node, path, key, ctx, S) {
    return dirs(S, node, path, key).map(function (x) {
      var k = ctx.esc(x.key), open = !!S.open[x.key];
      return '<details class="trd" data-ff-dir="' + k + '"' + (open ? ' open' : '') + '><summary data-ff-sum="' + k + '"><i class="ph ph-caret-right" aria-hidden="true"></i><span class="x" data-raw>' + ctx.esc(x.d.name) + (x.nth ? ' (' + x.nth + ')' : '') + '</span><span class="k">' + ctx.esc(count(S, x)) + '</span></summary>' +
        '<div class="tri">' + (open ? inside(x, ctx, S) : '') + '</div></details>';
    }).join('');
  }
  function words(q) { return q.toLowerCase().split(/\s+/).filter(Boolean); }
  function found(S, tree) {
    var w = words(S.q), a = all(S, tree);
    a.files = a.files.filter(function (x) { var t = x.p.toLowerCase(); return w.every(function (k) { return t.indexOf(k) !== -1; }); });
    return a;
  }
  function list(tree, ctx, S) {
    if (!words(S.q).length) return '<div class="tree">' + folders(tree, '', '', ctx, S) + '</div>';
    return rows(found(S, tree).files, S.shown, ctx, S, 'data-ff-next', true);
  }
  function said(tree, S) {
    if (!words(S.q).length) return '';
    var a = found(S, tree), n = a.files.length;
    return (n ? n + ' file' + (n === 1 ? '' : 's') + ' found.' : 'No file found.') +
      (a.unread ? ' ' + a.unread + ' folder' + (a.unread === 1 ? ' hasn\'t' : 's haven\'t') + ' been searched yet. To include ' + (a.unread === 1 ? 'it' : 'them') + ', clear the box and open ' + (a.unread === 1 ? 'it' : 'them') + ', then search again.' : '');
  }
  function html(tree, ctx) {
    var S = st(ctx), box = S.q || all(S, tree).files.length > STEP;
    return (box ? '<input class="inp ff-q" id="ffFind" type="search" data-ff-q autocomplete="off" placeholder="Find a file" aria-label="Find a file in this folder" value="' + ctx.esc(S.q) + '">' : '') +
      '<p class="fnote" data-ff-said role="status">' + ctx.esc(said(tree, S)) + '</p><div data-ff-list>' + list(tree, ctx, S) + '</div>';
  }

  function wire(host, ctx, tree) {
    var S = st(ctx), area = host.querySelector('[data-ff-list]'), box = host.querySelector('[data-ff-q]'), line = host.querySelector('[data-ff-said]'), msg = document.getElementById('folderMsg');
    if (!area) return;
    var dirAt = function (key) { return Array.prototype.filter.call(area.querySelectorAll('[data-ff-dir]'), function (d) { return d.getAttribute('data-ff-dir') === key; })[0]; };
    var paint = function () { area.innerHTML = list(tree, ctx, S); line.textContent = said(tree, S); };
    var fill = function (key) {
      var d = dirAt(key), at = S.at[key];
      if (words(S.q).length) { paint(); return; }   // read while a search is showing: it may hold more of what was typed
      if (!d || !at) return;
      d.querySelector('.tri').innerHTML = inside(at, ctx, S);
      d.querySelector('summary .k').textContent = count(S, at);
    };
    var read = function (key) {
      var at = S.at[key], path = at && at.path;
      if (!at || at.odd || S.asking[key]) return;
      delete S.bad[key];
      S.asking[key] = JP.drive.timed(global.GVC_DRIVE.listJob(ctx.row.drive_folder, path, { timeoutMs: JP.drive.ms(), home: ctx.row })).then(function (xs) {
        S.lists[key] = Object.assign(xs.map(function (x) { return !isDir(x) && !(x.thumb && S.R.showable(path + '/' + x.name) && RULES().thumbOk(x.thumb)) ? Object.assign({}, x, { thumb: null }) : x; }), { held: xs.held, heldDirs: xs.heldDirs });
      }, function (e) { S.bad[key] = e.timeout ? JP.drive.FAIL : (e.message || 'Couldn\'t read it.'); }).then(function () {
        delete S.asking[key];
        // a redraw while it was read put a new card here: that one is drawn from the same memory
        var now = document.querySelector('#folderBody [data-ff-list]');
        if (now && now !== area && now.__ff) now.__ff(key); else fill(key);
      });
    };
    area.__ff = fill;
    // Drive is connected again: what couldn't be read for that reason is read now
    if (JP.drive.mode(ctx) === 'live') Object.keys(S.bad).forEach(function (k) { if (RECONNECT.test(S.bad[k]) && S.open[k] && S.at[k]) { read(k); fill(k); } });
    // toggle doesn't bubble, so it is caught on the way down; setting innerHTML with an open folder fires it too, and then nothing is new
    area.addEventListener('toggle', function (e) {
      var d = e.target, key = d.getAttribute && d.getAttribute('data-ff-dir');
      if (key == null) return;
      if (!d.open) { delete S.open[key]; return; }
      var at = S.at[key], was = S.open[key];
      S.open[key] = true;
      if (!was) fill(key);
      if (at && unread(S, key, at.d) && !S.bad[key]) read(key);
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
      global.GVC_DRIVE_WEB.fresh();
      JP.drive.again(ctx).then(function (x) {
        if (x.tree.broken || !area.isConnected) return;
        if (area.contains(document.activeElement)) return;   // someone is on one of its buttons: the icons stand until the next draw
        tree = x.tree; S.lists = {}; S.at = {}; all(S, tree);
        paint();
        Object.keys(S.open).forEach(function (p) { var n = S.at[p]; if (n && unread(S, p, n.d)) read(p); });
      }, function () { /* the icons stand */ });
    }, true);
    if (!box) return;
    box.addEventListener('input', function () { S.q = box.value; S.shown = STEP; paint(); });
    if (S.q) box.addEventListener('focus', function () { box.setSelectionRange(box.value.length, box.value.length); }, { once: true });   // the page puts the focus back after a redraw: typing goes on at the end
  }

  JP.files = { html: html, wire: wire };
})(window);
