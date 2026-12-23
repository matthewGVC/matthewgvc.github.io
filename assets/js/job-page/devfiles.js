/* ============================================================
   JOB PAGE: what is in a development's Drive folder, and its Marketing card (overhaul 7b-1).

     GVC_JP.devFiles.card(ctx)   a development's Marketing card: one quiet row per top folder, then its social posts; '' with neither
     GVC_JP.devFiles.html(ctx)   the folders as rows, for a one-house development's "More in the Drive folder" (D141); '' before the first scan
     GVC_JP.devFiles.word(ctx)   how many files that is

   What is in the development's Drive folder, as the helper's nightly scan
   found it (dev_projects.scan, 0023; helper/scan.js devScan): each top
   folder with Open, its file count, its newest date and when the folder was last read, and Open newest for its
   newest finished file (PDF, picture, video). Never a file's own name (Matt,
   11-03): the date says which. Development folders
   don't follow the listing layout, so the folders are shown as they are named.
   An events folder lists each event's pieces (Trifold, Screen loop...), each with Open for the
   piece's newest finished file (Source and Archive left out).
   An agent has no folder rows (stage 8): theirs is the pieces of the approved folder, by kind (Brochure, Fact sheet, Floorplans,
   Finishes), each with Open for its newest file.
   Paperwork and money files are never in the scan. Making pieces for a
   development comes later (docs/overhaul-plan.md, 7b-1); this only shows them.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var DRIVE_URL = /^https:\/\/drive\.google\.com\//;
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function day(v) {
    var t = Date.parse(v);
    if (isNaN(t)) return '';
    var d = new Date(t);
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + (d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '');
  }

  /* a folder's icon by what its name says it holds */
  var KIND = [[/photo|render|image/i, 'images'], [/floor ?plan/i, 'blueprint'], [/brochure|trifold|book/i, 'book-open'], [/video|film|reel/i, 'video-camera'], [/sign/i, 'signpost'],
    [/event|open house/i, 'confetti'], [/social|post/i, 'megaphone'], [/logo|brand/i, 'palette'], [/web/i, 'globe'], [/sheet|fact/i, 'file-text']];
  function iconOf(name) { return (KIND.filter(function (k) { return k[0].test(name); })[0] || [0, 'folder'])[1]; }
  function groupsOf(ctx) { var s = ctx.row.scan; return ctx.slim || !s || !s.scannedAt ? null : s.groups || []; }   // the Drive folder is not an agent's (stage 8)
  // the newest approved PDF of each kind, picked by the nightly scan (helper/scan.js devScan)
  var PIECES = [['Brochure', 'brochure', 'book-open'], ['Fact sheet', 'factsheet', 'file-text'], ['Floorplans', 'floorplans', 'blueprint'], ['Finishes', 'finishes', 'palette']];
  function approved(ctx) {
    var s = ctx.row.scan, got = {};
    ((s && s.scannedAt && s.groups) || []).forEach(function (g) { for (var k in g.pieces || {}) if (!got[k]) got[k] = g.pieces[k]; });
    return PIECES.map(function (k) { var f = got[k[1]]; return f && DRIVE_URL.test(f.url || '') ? { name: k[0], icon: k[2], file: f } : null; }).filter(Boolean);
  }
  function agentCard(ctx) {
    var esc = ctx.esc, list = ctx.shared ? [] : approved(ctx);
    return !list.length ? '' : '<div class="card" id="devFilesCard" data-open><div class="card-h"><div><h2>Marketing</h2></div></div>' + JP.kit.columns(list.map(function (x) {
      return '<div class="kt"><a class="ln kt-row" data-approved href="' + esc(global.GVC_PROPS && global.GVC_PROPS.asMe ? global.GVC_PROPS.asMe(x.file.url) : x.file.url) + '" target="_blank" rel="noopener"><i class="ph ph-' + x.icon + '" aria-hidden="true"></i><b>' + x.name +
        '</b><span class="ln-v">' + esc(x.file.modified ? day(x.file.modified) : 'Open') + '</span><i class="ph ph-arrow-up-right ln-go" aria-hidden="true"></i></a></div>';
    })) + '</div>';
  }
  function files(n) { return n.toLocaleString('en-US') + ' file' + (n === 1 ? '' : 's'); }
  function word(ctx) { var g = groupsOf(ctx); return g ? files(g.reduce(function (n, x) { return n + (+x.count || 0); }, 0)) : ''; }

  function rows(ctx) {
    var esc = ctx.esc, I = ctx.I;
    return (groupsOf(ctx) || []).map(function (g, i) {
      var n = +g.count || 0, top = (g.files || []).filter(function (f) { return DRIVE_URL.test(f.url || ''); })[0];
      var open = (top ? '<a class="b sm ghost" data-dev-newest href="' + esc(top.url) + '" target="_blank" rel="noopener">' + I('arrow') + 'Open newest</a>' : '') +
        (DRIVE_URL.test(g.url || '') ? '<a class="b sm ghost" href="' + esc(g.url) + '" target="_blank" rel="noopener">' + I('folder') + 'Open folder</a>' : '');
      var evs = (g.events || []).map(function (ev) {
        return (ev.pieces || []).map(function (pc) {
          return !DRIVE_URL.test(pc.url || '') ? '' : '<div class="dv-p" data-dev-piece="' + esc(ev.name + ' | ' + pc.name) + '"><span><b>' + esc(pc.name) + '</b><small>' + esc(ev.name + (pc.modified ? ', ' + day(pc.modified) : '')) + '</small></span>' +
            '<a class="b sm ghost" href="' + esc(pc.url) + '" target="_blank" rel="noopener">' + I('arrow') + 'Open</a></div>';
        }).join('');
      }).join('');
      var line = '<i class="ph ph-' + iconOf(g.name) + '" aria-hidden="true"></i><b>' + esc(g.name) + '</b><span class="ln-v">' + (n ? n.toLocaleString('en-US') : 'Empty') + '</span>', body = (g.newest ? '<div class="d">' + esc(files(n) + ', newest ' + day(g.newest) + '. Read ' + day(ctx.row.scan.scannedAt)) + '</div>' : '') + (open ? '<div class="kt-menu">' + open + '</div>' : '') + evs;
      return '<div class="kt" data-dev-folder="' + esc(g.name) + '">' + (body ? '<button class="ln kt-row" type="button"' + JP.fold.attrs('dev-files-' + i) + '>' + line + '<i class="ph ph-caret-right ln-go" aria-hidden="true"></i></button>' +
        JP.fold.panel('dev-files-' + i, body, false, ' class="kt-in"') : '<div class="ln kt-row off">' + line + '</div>') + '</div>';
    });
  }

  function html(ctx) {
    var g = groupsOf(ctx);
    return !g ? '' : g.length ? JP.kit.columns(rows(ctx)) : '<p class="soft">The folder has nothing in it yet.</p>';
  }

  function card(ctx) {
    if (ctx.slim) return agentCard(ctx);
    var g = groupsOf(ctx), posts = JP.posts.word(ctx), list = rows(ctx);
    if (!g && !posts) return '';
    if (posts || list.length) list.push(JP.kit.row(ctx, { key: 'posts', title: 'Social posts', val: posts || 'None yet', off: !posts, id: 'postsCount', slot: posts ? JP.posts.html(ctx) : '' }));
    return '<div class="card" id="devFilesCard"><div class="card-h"><div><h2>Marketing</h2></div><span class="card-n">' + (g && word(ctx) !== files(0) ? word(ctx) : posts || 'Nothing made yet') + '</span></div>' +
      (list.length ? JP.kit.columns(list) : '<p class="soft">The folder has nothing in it yet.</p>') + '</div>';
  }

  JP.devFiles = { html: html, card: card, word: word };
})(typeof window !== 'undefined' ? window : globalThis);
