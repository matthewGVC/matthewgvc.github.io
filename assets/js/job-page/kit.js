/* ============================================================
   JOB PAGE: the Marketing materials card (spec §2.7, S12, S16, D60, D74; one card, Matt 11-03).

     GVC_JP.kit.html(ctx, inner)      the card: one small tile per piece, near the top of the page.
                                      Floorplan, Photos and Video: the file found on Drive
                                      against Asana's step (the track). Showsheet, Brochure,
                                      Postcard, Seller Package (with its map) and Signage:
                                      ONE status word per piece made from the job (Not made yet
                                      · Done · Out of date, with what changed · Not tracked),
                                      and every action of the piece together: Make / Update
                                      (the helper, 0017: [data-build], ctx.canAsk, the newest
                                      request's state in [data-build-state]), Open and Copy Drive
                                      link (the helper's PDF, else the file the track found),
                                      Edit (the owner's: it opens the piece's own tool); nothing else for anyone else.
                                      A tile shows the piece's name, its one status word and its
                                      lines; its name opens the file when there is one, and its
                                      actions sit behind a "..." button (a disclosure menu), or in a
                                      row under the tile on a phone.
                                      The header counts the rows that are done. inner: the
                                      floorplans, photos and posts sections below the rows.
     GVC_JP.kit.piecesHtml(ctx)       a pitch's Pieces card (Seller Package and Map)
     GVC_JP.kit.wire(host, ctx)       the card's controls; Drive's read repaints the rows
     GVC_JP.kit.wirePieces(ctx, host) the made PDFs' Copy Drive link buttons (after each paint)

   Never a file's own name on the card: "Updated 5 Dec · 24 photos", "Made 3 Nov · A5 · 6
   older versions". The track's states: done (file and tick) · fileOpen (file, Asana open) ·
   tickedNoFile · notHere (ticked before the listing's fresh folder began) · notStarted · notUsed (signage in NYC: no row) · tracked (video, tracked only).
   Drawn from last night's scan at once, then live from Drive when it is connected here. Open
   goes to the file's own page on drive.google.com when Drive is read through Google, else shows
   it from Drive (desktop); Copy Drive link asks the helper (POST /drive-link), else uses the
   scan's stored link, else copies the G: path. A piece with a file but no Asana step to match
   (brochure, signage) says so. Under the rows: the checklist-only steps (Advertising Spots,
   NYC's Just Listed Email).
   ctx.doc is the showsheet's documents row; ctx.onSheet(result) hears each judgement (the
   page's Update button: "Update showsheet", "Update 2 out-of-date pieces").
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var STATE = {
    done: ['Done', 'made dot'], fileOpen: ['File, Asana open', 'stale'], tickedNoFile: ['Ticked, no file', 'stale'], notHere: ['Not in this folder yet', ''],
    notStarted: ['Not started', ''], notUsed: ['Not used here', ''], tracked: ['Tracked only', '']
  };
  var ICON = { floorplan: 'file', photos: 'photo', showsheet: 'file', brochure: 'file', postcard: 'file', signage: 'file', video: 'file', openhouse: 'file' };
  var NO_STEP = ['brochure', 'signage'];
  // the track's keys whose rows are pieces made from the job (their status is the piece's)
  var PIECE_KEYS = ['showsheet', 'brochure', 'postcard', 'signage'];
  // one status word per piece: word, and the chip's class
  var WORD = { none: ['Not made yet', ''], untracked: ['Not tracked', ''], fresh: ['Done', 'made dot'], stale: ['Out of date', 'stale'] };
  var current = {};   // kit key → the newest current piece { path?, name, url? } of the last draw
  var lastTree = null;   // the folder as Drive was last read live here: its folders' Drive links (Drive through Google)
  /* what Open may show as a blob: types that never run script (no svg, no html) */
  var SAFE_EXT = /\.(pdf|jpe?g|png|webp|gif|mp4|mov|m4v|webm)$/i;
  var SAFE_TYPE = /^(application\/pdf|image\/(jpeg|png|webp|gif)|video\/[a-z0-9.+-]+)$/i;
  var TYPE_OF = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
    mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/mp4', webm: 'video/webm' };
  function keyOf(cur) { for (var k in current) if (current[k] === cur) return k.split(':')[0]; return null; }
  function say(t) { var m = document.getElementById('kitMsg'); if (m) m.textContent = t || ''; if (JP.drive) JP.drive.msgs.kit = t || ''; }

  function ms(v) { var t = Date.parse(v); return isNaN(t) ? 0 : t; }
  function newest(list, key) {
    return global.GVC_KIT.realFiles(list, key).filter(function (f) { return !f.archived; }).sort(function (a, b) { return ms(b.modified) - ms(a.modified); })[0] || null;
  }

  /* every plan a person may want to open: each level or unit of the newest version, then each
     alternate layout, every one its own way in, so Open never lands on whichever was saved last.
     The branded render of each, where there is one. */
  function planLevels(list) {
    var PJ = global.GVC_PIECEJOB;
    if (!PJ || !PJ.planSets) return [];
    /* last night's scan keeps names and links, not paths: the name stands in for the path there */
    var files = global.GVC_KIT.realFiles(list, 'floorplan').filter(function (f) { return !f.archived && (f.path || f.name); })
      .map(function (f) { return f.path ? f : { name: f.name, path: f.name, modified: f.modified, url: f.url, scanned: true }; });
    var sets = PJ.planSets(files);
    if (!sets.current.length && !sets.alternates.length) return [];
    function entry(p, label, alt) {
      var f = files.filter(function (x) { return x.path === p.path; })[0] || { path: p.path, name: p.path.split('/').pop() };
      return { path: f.scanned ? null : f.path, name: f.name || p.path.split('/').pop(), url: f.url, modified: f.modified, version: p.version, label: label, alternate: alt };
    }
    function words(name) {
      var base = String(name).replace(/\.[a-z0-9]+$/i, '');
      return (base.split(/\s+-\s+/).pop() || base).replace(/\b(unbranded|branded|mls|v\d+)\b/gi, '').replace(/[_\s]+/g, ' ').trim();
    }
    var cur = sets.current.map(function (p) {
      return entry(p, sets.current.length > 1 ? words(p.path.split('/').pop()) : 'Current layout', false);
    });
    var alts = sets.alternates.map(function (p) {
      return entry(p, sets.alternates.length > 1 ? words(p.path.split('/').pop()) : 'Alternate layout', true);
    });
    return cur.concat(alts);
  }


  /* ---------- the Showsheet's record (Slice 4: S15, S20, S21) ----------
     judge(ctx, pieces, live) → GVC_STALE's { state, changes } for the showsheet, or null
     (not a listing, the check isn't loaded, or it couldn't read the record). Live from Drive
     the photo and floorplan dates count too (the same picks the sheet makes); from the scan
     they're unknown. A file found live or in last night's scan counts, as in the sheet's bar. */
  var IMG = /\.(jpe?g|png|webp)$/i;
  var DRIVE_LINK = /^https:\/\/drive\.google\.com\//;
  // open Drive in the signed-in person's own Google account, not the browser's first one (GVC_PROPS.asMe)
  var asMe = function (u) { return global.GVC_PROPS && global.GVC_PROPS.asMe ? global.GVC_PROPS.asMe(u) : u; };
  // the clock the read's file dates are on: Google's (Drive through Google) or G:'s
  function clockOf(files) { return files.some(function (f) { return f.clock === 'google'; }) ? 'google' : 'disk'; }
  function judge(ctx, pieces, live) {
    var ST = global.GVC_STALE;
    if (!ST || ctx.kind !== 'listing') return null;
    pieces = pieces || {};
    var scanned = ((ctx.row.scan && ctx.row.scan.pieces) || {}).showsheet;
    var opts = { fileFound: !!(newest(pieces.showsheet) || newest(scanned)) };
    if (live) {
      var R = global.GVC_DRIVE_RULES;
      var ok = function (f) { return !f.archived && f.path && R.allowedInJob(f.path) && !R.isJunk(f.name); };
      var photos = (pieces.photos || []).filter(ok).filter(function (f) { return IMG.test(f.name); }), plans = (pieces.floorplan || []).filter(ok);
      opts.files = {};
      photos.concat(plans).forEach(function (f) { opts.files[f.path] = { modified: f.modified }; });
      opts.editedPaths = photos.map(function (f) { return f.path; });
      opts.clock = clockOf(photos.concat(plans));
      opts.floorplan = global.GVC_SHEETJOB.pickFloorplan(plans);
    }
    try { return ST.stale(ctx.doc || null, ctx.row, opts); }
    catch (e) { return null; }   // a record the check can't read never takes the page down
  }
  function sheetHref(ctx, rebuild) {
    return '../../tools/showsheet/?listing=' + encodeURIComponent(ctx.row.slug) + (rebuild ? '&rebuild=1' : '');
  }

  /* ---------- 0017: the helper makes a piece from one click (overturns D89, D91) ----------
     Make / Rebuild on a piece asks the helper (a piece_requests row, through the page's
     [data-build] handler); the piece's own page stays one click away as Open. Only the owner
     (ctx.canAsk: Matt, 2026-12-11) sees Make, Update and Edit, on any device; everyone else sees
     the status, Open and Copy Drive link. The map is still made in Map Studio.
     The tile says where the newest request is: waiting for the helper, being made, or why it couldn't. */
  var HELPER_MAKES = ['showsheet', 'brochure', 'postcard-listed', 'postcard-sold', 'seller', 'signage'];
  function requestOf(ctx, tool) {
    return (ctx.requests || []).filter(function (r) { return r && r.tool === tool; })
      .sort(function (a, b) { return a.asked_at < b.asked_at ? 1 : a.asked_at > b.asked_at ? -1 : 0; })[0] || null;
  }
  function openRequest(ctx, tool) { var r = requestOf(ctx, tool); return r && (r.status === 'waiting' || r.status === 'working') ? r : null; }
  // a request's time of day (named apart from clockOf: a second declaration would replace it)
  function timeOf(v) {
    var d = new Date(v);
    if (isNaN(d)) return '';
    var t = ((d.getHours() % 12) || 12) + ':' + String(d.getMinutes()).padStart(2, '0') + ' ' + (d.getHours() < 12 ? 'am' : 'pm');
    return d.toDateString() === new Date().toDateString() ? t : JP.drive.day(v) + ', ' + t;
  }
  /* the request line under a piece, and the one-click button (or '') */
  function buildBits(ctx, tool, s, doc, name) {
    var esc = ctx.esc, out = { line: '', btn: '' };
    if (HELPER_MAKES.indexOf(tool) === -1 || !ctx.canAsk || ctx.kind === 'dev') return out;
    var r = requestOf(ctx, tool), open = openRequest(ctx, tool);
    var builtAt = Date.parse((doc && doc.built_at) || ((doc && doc.output) || {}).madeAt || 0) || 0;
    if (open && open.status === 'working') out.line = 'The helper is making it now…';
    else if (open) out.line = 'Waiting for the helper on Matt\'s desktop (asked ' + timeOf(open.asked_at) + (open.asked_name ? ' by ' + open.asked_name : '') + ')';
    else if (r && r.status === 'failed' && (Date.parse(r.asked_at) || 0) > builtAt) out.line = 'The helper couldn\'t make it: ' + (r.message || 'it stopped.');
    if (out.line) out.line = '<div class="d" data-build-state="' + esc(tool) + '">' + esc(out.line) + '</div>';
    if (s.state !== 'stale' && s.state !== 'none') return out;
    if (!ctx.row.drive_folder) {
      out.line += '<div class="d" data-build-state="' + esc(tool) + '">Link the Drive folder so the helper can make it.</div>';
      return out;
    }
    var label = open ? (open.status === 'working' ? 'Making…' : 'Waiting for the helper') : s.state === 'stale' ? 'Update ' + (name || 'showsheet') : 'Make ' + (name || 'showsheet');
    out.btn = '<button class="b sm primary" type="button" data-build="' + esc(tool) + '"' + (open ? ' disabled' : '') + '>' + esc(label) + '</button>';
    return out;
  }

  /* ---------- the pieces' records (Slice 5: spec S16) ----------
     Each piece made from the job: the Showsheet, the Brochure, the Postcards (Just Listed and
     Just Sold), the Seller Package and its Map (a pitch's Seller and Map on its own page), and
     the Signage. Same words and buttons for each: Not made yet / Up to date / Out of date /
     Not tracked; Make / Open / Rebuild. A teammate sees the status, Open and Copy link, never Make. */
  var TOOLS_OF = { brochure: ['brochure'], postcard: ['postcard-listed', 'postcard-sold'], signage: ['signage'] };
  var NAME = { brochure: 'brochure', 'postcard-listed': 'Just Listed postcard', 'postcard-sold': 'Just Sold postcard', seller: 'seller package', 'pitch-map': 'map',
    signage: 'sign' };
  var DIR = { brochure: 'brochure', 'postcard-listed': 'postcard', 'postcard-sold': 'postcard', seller: 'seller-package', 'pitch-map': 'map-studio',
    signage: 'signage' };
  // postcards share one folder (which card a file is can't be told); pitch pieces have no kit folder
  var FOLDER_KEY = { brochure: 'brochure', signage: 'signage' };
  function docOf(ctx, tool) {
    if (tool === 'showsheet') return ctx.doc || (ctx.docs || []).filter(function (d) { return d && d.tool === tool; })[0] || null;
    return (ctx.docs || []).filter(function (d) { return d && d.tool === tool; })[0] || null;
  }
  function judgeTool(ctx, tool, pieces, live) {
    if (tool === 'showsheet') return judge(ctx, pieces, live);
    var ST = global.GVC_STALE, PJ = global.GVC_PIECEJOB;
    if (!ST || !PJ) return null;
    pieces = pieces || {};
    var key = FOLDER_KEY[tool], scanned = key && ((ctx.row.scan && ctx.row.scan.pieces) || {})[key];
    var opts = { fileFound: !!key && !!(newest(pieces[key]) || newest(scanned)) };
    if (live && ctx.kind === 'listing') {
      var R = global.GVC_DRIVE_RULES;
      var ok = function (f) { return !f.archived && f.path && R.allowedInJob(f.path) && !R.isJunk(f.name); };
      var photos = (pieces.photos || []).filter(ok).filter(function (f) { return IMG.test(f.name); }), plans = (pieces.floorplan || []).filter(ok);
      opts.files = {};
      photos.concat(plans).forEach(function (f) { opts.files[f.path] = { modified: f.modified }; });
      opts.editedPaths = photos.map(function (f) { return f.path; });
      opts.clock = clockOf(photos.concat(plans));
      opts.plans = PJ.pickFloorplans(plans);
    }
    try { return ST.stale(docOf(ctx, tool), ctx.row, opts); }
    catch (e) { return null; }
  }
  /* the Photos row points at the whole Photos folder, not its newest file (Sydney's note):
     the folder of that file up to its "Photos" folder, else the file's own folder */
  function photosDir(cur) {
    var segs = String((cur && cur.path) || '').split('/').slice(0, -1);
    for (var i = 0; i < segs.length; i++) if (/^photos$/i.test(segs[i])) return segs.slice(0, i + 1).join('/');
    return segs.length ? segs.join('/') : 'Photos';
  }
  /* a folder's Drive link in the live tree ('Photos/Edits'), or null */
  function dirUrl(tree, rel) {
    var node = tree;
    String(rel || '').split('/').filter(Boolean).forEach(function (n) {
      node = node && (node.children || []).filter(function (c) { return c.kind === 'directory' && c.name === n; })[0];
    });
    return node && node !== tree && DRIVE_LINK.test(node.url || '') ? node.url : null;
  }
  function pieceHref(ctx, tool, rebuild) {
    var q = (ctx.kind === 'pitch' ? 'pitch' : 'listing') + '=' + encodeURIComponent(ctx.row.slug);
    if (tool === 'postcard-sold') q += '&card=sold';
    return '../../tools/' + DIR[tool] + '/?' + q + (rebuild ? '&rebuild=1' : '');
  }
  function soldYet(ctx) {
    var r = ctx.row || {};
    return r.stage === 'Sold' || r.stage === 'Rented' || ((r.core || {}).closePrice != null);
  }
  /* the reason a piece is not up to date, said beside its status word */
  function reasonOf(s) {
    if (s.state === 'untracked') return 'Made before the workspace kept track';
    if (s.state === 'stale') return 'Changed on the job since it was made: ' + global.GVC_STALE.words(s.changes);
    return '';
  }
  /* one piece's lines and its way in: its status word, its reason, its made line, its action(s) */
  function pieceBits(ctx, tool, s, extra) {
    var esc = ctx.esc, doc = docOf(ctx, tool), out = (doc && doc.output) || null, name = NAME[tool] || tool;
    var head = name.charAt(0).toUpperCase() + name.slice(1);
    if (tool === 'postcard-sold' && !soldYet(ctx) && s.state === 'none') {
      return { lines: '<div class="d" data-piece-line="' + esc(tool) + '">' + esc(head) + ': once the job is sold</div>', act: '', url: null, at: 0, linked: false, made: false };
    }
    var word = WORD[s.state] || [s.state, ''];
    if (ctx.slim && s.state === 'untracked') word = ['On Drive', ''];   // an agent reads that the file exists; how it was recorded is the editors'
    var prefix = TOOLS_OF.postcard.indexOf(tool) !== -1 || tool === 'pitch-map' ? esc(head) + ': ' : '';
    var lines = '<div class="d" data-piece-line="' + esc(tool) + '">' + prefix + '<span class="chip ' + word[1] + '" data-piece-state="' + esc(tool) + '">' + esc(word[0]) + '</span></div>';
    var why = ctx.slim && s.state === 'untracked' ? '' : reasonOf(s);
    if (why) lines += '<div class="d" data-piece-why="' + esc(tool) + '">' + esc(why) + '</div>';
    var got = DRIVE_LINK.test(String((out && out.url) || '')) ? out.url : null;   // the PDF in Drive, if the helper wrote one
    var at = Date.parse((doc && doc.built_at) || (out && out.madeAt) || 0) || 0;   // the same date buildBits reads
    if (out && (s.state === 'fresh' || s.state === 'stale')) {
      var when = JP.drive.day(out.madeAt || doc.built_at);
      var made = ['Made' + (when ? ' ' + esc(when) : '')];
      if (out.paper) made.push(esc(String(out.paper).toUpperCase()));
      if (out.via === 'print') made.push('printed by hand, file not tracked');
      if (extra) made.push(esc(extra));
      lines += '<div class="d" data-piece-made="' + esc(tool) + '">' + made.join(' · ') + '</div>';
    }
    // the made PDF: Open and Copy Drive link, the same two buttons as the Marketing track's files, for everyone
    var get = got && (s.state === 'fresh' || s.state === 'stale') && out.via !== 'print'
      ? '<a class="b sm ghost" data-piece-get="' + esc(tool) + '" href="' + esc(got) + '" target="_blank" rel="noopener">' + ctx.I('arrow') + 'Open</a>' +
        '<button class="b sm ghost" type="button" data-piece-copy="' + esc(tool) + '" aria-label="Copy the ' + esc(name || tool) + '\'s Drive link">' + ctx.I('copy') + 'Copy link</button>' : '';
    if (HELPER_MAKES.indexOf(tool) !== -1) {
      // 0017: the helper makes it (one click, anyone who may ask); the piece's own page is where its wording changes
      var b = buildBits(ctx, tool, s, doc, tool === 'showsheet' ? '' : name);
      // no "Ask Matt": making is Matt's alone, so everyone else just sees the piece's status (stage 8)
      // the showsheet's generator is Claude's to run (Matt 11-02): its row opens the sheet itself, never the tool
      // its own page, where the wording changes: Edit, for whoever may make it (no View: a tool opens for the owner only)
      var open = tool === 'showsheet' || !ctx.canAsk ? '' : '<a class="b sm ghost" data-piece="' + esc(tool) + '" href="' +
        esc(pieceHref(ctx, tool, s.state === 'stale')) + '">' + esc('Edit ' + name) + '</a>';
      return { lines: lines + b.line, act: b.btn + get + open, url: got && get ? got : null, at: at, linked: !!get, made: lines.indexOf('data-piece-made') !== -1 };
    }
    // the map: made by a person in Map Studio; a teammate gets the file or asks Matt
    var flags = { linked: !!get, made: lines.indexOf('data-piece-made') !== -1, url: got && get ? got : null, at: at };
    if (!ctx.canEdit) return Object.assign({ lines: lines, act: get }, flags);
    var a, verb = tool === 'pitch-map' ? 'Make the map' : 'Make ' + name;
    a = s.state === 'fresh' || s.state === 'untracked' ? ['Edit ' + (tool === 'pitch-map' ? 'map' : name), false, 'ghost']
      : s.state === 'stale' ? ['Update ' + name, true, 'primary'] : [verb, false, 'primary'];
    return Object.assign({ lines: lines, act: get + '<a class="b sm ' + a[2] + '" data-piece="' + esc(tool) + '" href="' + esc(pieceHref(ctx, tool, a[1])) + '">' + esc(a[0]) + '</a>' }, flags);
  }
  /* every piece of the job with its judgement, for the header's Rebuild n stale */
  function judgeAll(ctx, pieces, live) {
    var out = [], add = function (tool) { var s = judgeTool(ctx, tool, pieces, live); if (s) out.push({ tool: tool, s: s, href: tool === 'showsheet' ? sheetHref(ctx, true) : pieceHref(ctx, tool, true) }); };
    if (ctx.kind === 'pitch') { add('seller'); add('pitch-map'); return out; }
    if (ctx.kind !== 'listing') return out;
    add('showsheet'); add('brochure');
    if (ctx.row.kind !== 'rental') { add('postcard-listed'); add('postcard-sold'); add('seller'); }
    if (global.GVC_MARKETS.signage(ctx.row.market) && ctx.row.kind !== 'rental') add('signage');   // markets.js: no signs in New York; the For Sale sign isn't for a rental
    return out;
  }
  /* ---------- the tiles (stage 9, decision 60) ----------
     One tile per piece: a main control (the icon and the name), its lines, and its actions.
     The main control is a real link or button, never a click on a div: an <a> with a Drive link
     (it passes the same DRIVE_LINK guard as Open), a <button data-tile-open> when Drive is live
     here and the file opens through the page, or plain text when there is nothing to open.
     The actions (Make / Update, Open, Copy Drive link, Open folder, Edit, a floorplan's levels)
     sit behind a "..." disclosure button on desktop and in a row under the tile on a phone; a
     tile with no action draws no "..." at all. */
  var MORE = '\u22EF';
  function mainControl(ctx, icon, title, m) {
    var esc = ctx.esc, inner = '<span class="ic">' + ctx.I(icon) + '</span><span class="nm">' + esc(title) + '</span>';
    if (m && m.href && DRIVE_LINK.test(m.href)) return '<a class="main" href="' + esc(m.href) + '" target="_blank" rel="noopener">' + inner + '</a>';
    if (m && m.open) return '<button class="main" type="button" data-tile-open="' + esc(m.open) + '">' + inner + '</button>';
    return '<span class="main">' + inner + '</span>';
  }
  function tile(ctx, o) {
    var esc = ctx.esc, id = (o.pitch ? 'kt-menu-pitch-' : 'kt-menu-') + o.key, acts = String(o.acts || '');
    // a long action list (a floorplan with two or more levels) spans both phone columns
    var wide = (acts.match(/<(?:button|a) class="b /g) || []).length >= 4 ? ' kt-wide' : '';
    return '<div class="kt' + (o.cls || '') + wide + '" data-kit="' + esc(o.key) + '"><div class="kt-top">' + mainControl(ctx, o.icon || 'file', o.title, o.main) +
      (acts ? '<button class="more" type="button" aria-expanded="false" aria-controls="' + esc(id) + '" aria-label="More actions for ' + esc(o.title) + '">' + MORE + '</button>' : '') +
      '</div><div class="kt-body">' + o.body + '</div>' + (acts ? '<div class="kt-menu" id="' + esc(id) + '">' + acts + '</div>' : '') + '</div>';
  }
  /* the file a piece's main control opens when the helper wrote no PDF: the found file, live (a button
     that reads it through the page) or from the scan (its Drive link) */
  function fileMain(cur, live) {
    if (!cur) return null;
    if (live && cur.path) return { open: null };
    return cur.url && DRIVE_LINK.test(cur.url) ? { href: cur.url } : null;
  }
  // the newer made PDF of a piece's tools (one tool, or the postcards and the Seller Package's two)
  function newerPdf(list) {
    var best = null;
    list.forEach(function (b) { if (b.url && (!best || b.at > best.at)) best = b; });
    return best ? { href: best.url } : null;
  }

  /* one tile of a pitch's Pieces card: its pieces' lines and actions, nothing when none applies */
  function pitchRow(ctx, key, title, tools) {
    var lines = '', acts = '', any = false, bits = [];
    tools.forEach(function (t) {
      var s = judgeTool(ctx, t, {}, false);
      if (!s) return;
      var b = pieceBits(ctx, t, s, '');
      lines += b.lines; acts += b.act; any = true; bits.push(b);
    });
    if (!any) return '';
    return tile(ctx, { key: key, pitch: true, title: title, main: newerPdf(bits), body: lines, acts: acts });
  }
  /* a pitch's Pieces card: its Seller Package and Map (a listing's pieces are rows of its Marketing card) */
  function piecesHtml(ctx) {
    if (!global.GVC_STALE || !global.GVC_PIECEJOB || ctx.kind !== 'pitch') return '';
    var rows = pitchRow(ctx, 'seller', 'Seller Package', ['seller']) + pitchRow(ctx, 'pitch-map', 'Map', ['pitch-map']);
    if (!rows) return '';
    return '<div class="card" id="piecesCard"><div class="card-h"><div><h2>Marketing materials</h2><p>Made from this pitch: its facts and comps. One status each.</p></div></div>' +
      '<div class="kit" tabindex="-1">' + rows + '</div></div>';
  }
  /* the Copy Drive link buttons of the pieces the helper made (the rows are repainted, so this runs after each paint) */
  function wirePieces(ctx, host) {
    host = host || document.getElementById('piecesHost');
    if (!host) return;
    bindDocument();
    host.querySelectorAll('[data-piece-copy]').forEach(function (b) {
      b.addEventListener('click', function () {
        var doc = docOf(ctx, b.dataset.pieceCopy), url = doc && doc.output && doc.output.url;
        if (!DRIVE_LINK.test(String(url || ''))) return;
        (global.navigator.clipboard ? global.navigator.clipboard.writeText(url) : Promise.reject(new Error('no clipboard')))
          .then(function () { say('Drive link copied.'); }, function () { say(url); });
      });
    });
    restoreFocus(host);
  }

  /* ---------- the "..." menus and focus (one set of listeners on the document, bound once) ----------
     A disclosure, not an ARIA menu: the button holds aria-expanded, its list is the tile's own
     .kt-menu. Esc, a click outside, tabbing out and a redraw close it. A redraw of the card (the
     live Drive read, the request poll's render()) remembers which tile held focus and gives it
     back to the same tile afterwards: its "...", else its main control, else the card. */
  var bound = false, pending = null;
  function closeMenus(except) {
    if (typeof document === 'undefined') return;
    [].forEach.call(document.querySelectorAll('.kt.open'), function (t) {
      if (t === except) return;
      t.classList.remove('open');
      var m = t.querySelector('.more');
      if (m) m.setAttribute('aria-expanded', 'false');
    });
  }
  function focusMore(t) {
    var m = t && t.querySelector('.more');
    if (m && m.getClientRects().length) m.focus({ preventScroll: true });
  }
  function bindDocument() {
    if (bound || typeof document === 'undefined') return;
    bound = true;
    document.addEventListener('click', function (e) {
      var tg = e.target, el = tg && tg.closest ? tg : null;
      if (!el) return;
      var more = el.closest('.kt .more');
      if (more) {
        var t = more.closest('.kt'), was = t.classList.contains('open');
        closeMenus(t);
        t.classList.toggle('open', !was);
        more.setAttribute('aria-expanded', was ? 'false' : 'true');
        return;
      }
      [].forEach.call(document.querySelectorAll('.kt.open'), function (t) {
        var menu = t.querySelector('.kt-menu');
        if (menu && menu.contains(el)) {
          if (!el.closest('a, button')) return;   // the text of a floorplan level: the menu stays
          closeMenus(); focusMore(t);             // a menu closes after any item in it is clicked
        } else closeMenus();
      });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      var t = document.querySelector('.kt.open');
      if (!t) return;
      closeMenus(); focusMore(t);
    });
    // tabbing out closes it: focus lands outside the tile, or back on the "..." from the menu's first item (Shift+Tab).
    // focusin, not focusout: Mac Safari and Firefox don't focus a clicked button
    document.addEventListener('focusin', function (e) {
      [].forEach.call(document.querySelectorAll('.kt.open'), function (t) {
        var menu = t.querySelector('.kt-menu');
        if (!t.contains(e.target) || (e.target.classList && e.target.classList.contains('more') && menu && menu.contains(e.relatedTarget))) closeMenus();
      });
    });
  }
  /* before a card is redrawn: where did focus sit (only inside a tile card, so another card never loses it) */
  function remember() {
    pending = null;
    if (typeof document === 'undefined') return;
    var a = document.activeElement, root = a && a.closest ? a.closest('#kitBody, #piecesHost') : null;
    if (!root) return;
    var t = a.closest('.kt');
    pending = { root: root.id, key: t ? t.dataset.kit : null, kind: !t ? 'root' : a.classList.contains('more') || a.closest('.kt-menu') ? 'more' : 'main' };
  }
  function restoreFocus(root) {
    if (typeof document === 'undefined') return;
    closeMenus();
    var p = pending;
    if (!p || !root || root.id !== p.root) return;
    pending = null;
    var t = null;
    [].forEach.call(root.querySelectorAll('.kt'), function (x) { if (x.dataset.kit === p.key) t = x; });
    var el = null;
    if (t) {
      var more = t.querySelector('.more'), main = t.querySelector('a.main, button.main');
      el = p.kind === 'main' ? (main || more) : (more || main);
    }
    if (!el) el = root.id === 'kitBody' ? root : root.querySelector('.kit') || root;
    if (el.focus) el.focus({ preventScroll: true });
  }
  /* ---------- the Marketing card: one row per piece (Matt, 11-03) ----------
     Each row holds everything about its piece: its status (Done, Not made yet, Out of date and
     what changed), the Asana step, and every way in together: Make / Update / Edit, Open, Copy
     Drive link, Open folder. Never a file's own name: a date and a count say which file it is. */
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  function olderWords(n) { return n ? plural(n, 'older version') : ''; }
  // the tools a piece's row judges, or null when the piece isn't made for this job
  function pieceTools(ctx, key) {
    var r = ctx.row, rental = r.kind === 'rental';
    if (key === 'showsheet') return ['showsheet'];
    if (key === 'brochure') return ['brochure'];
    if (key === 'postcard') return rental ? null : ['postcard-listed', 'postcard-sold'];
    if (key === 'seller') return rental ? null : ['seller', 'pitch-map'];
    // no signs in New York; the For Sale sign isn't for a rental
    if (key === 'signage') return rental || !global.GVC_MARKETS.signage(r.market) ? null : ['signage'];
    return null;
  }
  // Open and Copy Drive link for a row's current file on Drive
  function fileActs(ctx, key, cur, live) {
    var esc = ctx.esc, out = '';
    if (!cur) return '';
    if (live && cur.path) out += '<button class="b sm ghost" type="button" data-open="' + esc(key) + '">' + ctx.I('arrow') + 'Open</button>';
    else if (cur.url && DRIVE_LINK.test(cur.url)) out += '<a class="b sm ghost" href="' + esc(cur.url) + '" target="_blank" rel="noopener">' + ctx.I('arrow') + 'Open</a>';
    return out + '<button class="b sm ghost" type="button" data-copy="' + esc(key) + '" aria-label="Copy the file\'s Drive link">' + ctx.I('copy') + 'Copy link</button>';
  }
  function stepLine(ctx, x) {
    var esc = ctx.esc, D = JP.drive;
    if (ctx.slim) return '';   // an agent reads what is made and opens it; the Asana step and its mismatch are the editors' (stage 11b)
    if (x.step) return 'Asana: ' + esc(x.step.name) + (x.step.done ? ', ticked' + (x.step.doneOn ? ' ' + esc(D.day(x.step.doneOn)) : '') + (x.step.who ? ' by ' + esc(x.step.who) : '') : ', open');
    return x.file && NO_STEP.indexOf(x.key) !== -1 ? 'No Asana step for this piece' : '';
  }
  /* a piece's row: its tools' lines and buttons, then Open and Copy Drive link for the file the
     track found when the helper's record has no Drive link of its own. done: every tool made and
     up to date (the Just Sold postcard only once the job is sold). */
  function pieceRow(ctx, key, title, tools, pieces, live, x) {
    var esc = ctx.esc, lines = '', acts = '', any = false, done = true, linked = false, made = false, cur = x ? current[key] : null, bits = [];
    var older = x ? olderWords(x.older) : '';
    tools.forEach(function (t, i) {
      var s = judgeTool(ctx, t, pieces, live);
      if (!s) return;
      // a file on Drive the workspace never recorded (made before it kept track) is not "Not made yet"
      if (s.state === 'none' && cur && t !== 'postcard-sold') s = { state: 'untracked', changes: [] };
      var b = pieceBits(ctx, t, s, made ? '' : older);
      lines += b.lines; acts += b.act; any = true; bits.push(b);
      if (b.linked) linked = true;
      if (b.made) made = true;
      if (!(t === 'postcard-sold' && !soldYet(ctx) && s.state === 'none') && s.state !== 'fresh' && s.state !== 'untracked') done = false;
    });
    if (!any) return null;
    if (cur && !linked) {
      if (!made) lines += '<div class="d" data-kit-file>' + esc(['On Drive', cur.modified ? 'updated ' + JP.drive.day(cur.modified) : '', older].filter(Boolean).join(' · ')) + '</div>';
      acts += fileActs(ctx, key, cur, live);
    }
    var step = x ? stepLine(ctx, x) : '';
    var cls = (x && (x.state === 'fileOpen' || x.state === 'tickedNoFile')) || lines.indexOf('chip stale') !== -1 ? ' stale' : ''; if (ctx.slim && !(lines.indexOf('chip stale') !== -1)) cls = '';
    // the main control: the newer made PDF of the tools; else the found file the helper has no PDF beside
    var main = newerPdf(bits) || (cur && !linked ? fileMain(cur, live) : null);
    if (main && main.open === null) main = { open: key };
    return { done: done, has: !!cur || made, title: title, html: tile(ctx, { key: key, title: title, cls: cls, main: main, acts: acts,
      body: lines + (step ? '<div class="d" data-step>' + step + '</div>' : '') +
        (x && x.mismatch && !ctx.slim ? '<div class="d kmm"><span class="code" title="' + esc(x.mismatch.code) + '">' + esc((window.GVC_WORDS ? GVC_WORDS.check(x.mismatch.code) : x.mismatch.code)) + '</span> ' + esc(x.mismatch.text) + '</div>' : '') }) };
  }

  /* a storage or parking picture alone is not the home's photos: true when every current photo's name says it is one. `total` is how many
     there are, where the scan kept only the newest few: with some unseen, nobody can tell, so false */
  function sideOnly(files, total) {
    var ph = global.GVC_KIT.realFiles(files, 'photos').filter(function (f) { return !f.archived && IMG.test(f.name || ''); });
    return ph.length > 0 && !(total > ph.length) && ph.every(function (f) { return /\b(storage|parking)\b/i.test(String(f.name).replace(/_/g, ' ')); });
  }
  /* a row with no piece made from the job (floorplan, photos, video): the track's state, its file's
     date and count, and its buttons */
  function trackRow(ctx, x, cur, pieces, live) {
    var esc = ctx.esc, I = ctx.I, D = JP.drive, st = STATE[x.state] || [x.state, ''];
    if (ctx.slim && x.state === 'tracked') st = ['On Drive', ''];
    var when = function (f) { return f && f.modified ? 'Updated ' + D.day(f.modified) : 'On Drive'; };
    var file, side = false;
    if (x.key === 'photos' && x.file) {
      // last night's scan keeps only the newest few photos: its own count of the usable ones says how many
      // (Selects + Finals or Edits, GVC_HEALTH; a scan made before it has only edited)
      var sc = ((((ctx.row.scan || {}).health || {}).counts || {}).photos || {});
      var counted = sc.usable != null ? sc.usable : sc.edited;
      var n = !live && +counted ? +counted : global.GVC_KIT.realFiles(pieces.photos, 'photos').filter(function (f) { return !f.archived && IMG.test(f.name || ''); }).length;
      file = esc([when(x.file), n ? plural(n, 'photo') : ''].filter(Boolean).join(' · '));
      side = x.state === 'done' && sideOnly(pieces.photos, n);
      if (side) st = ['Storage or parking only', ''];
    } else if (x.key === 'openhouse' && x.file) {
      // the open house folder holds several pieces (e-invite, trifold, flyer): its current PDFs, not "older versions"
      var nOh = global.GVC_KIT.realFiles(pieces.openhouse, 'openhouse').filter(function (f) { return !f.archived; }).length || 1;
      file = esc([when(x.file), plural(nOh, 'PDF')].join(' · '));
    } else file = x.file ? esc([when(x.file), olderWords(x.older)].filter(Boolean).join(' · ')) : x.older ? 'No current file · ' + esc(olderWords(x.older)) : 'No file found';
    var levels = x.key === 'floorplan' && cur ? planLevels(pieces.floorplan) : [], lv = '';
    if (levels.length === 1) {   // one plan: Open is that plan (its branded render), not the newest file
      cur = current.floorplan = levels[0];
      file = esc([when(cur), olderWords(x.older)].filter(Boolean).join(' · '));
      levels = [];
    }
    if (levels.length) {
      var nCur = levels.filter(function (l) { return !l.alternate; }).length, nAlt = levels.length - nCur;
      file = [nCur > 1 ? nCur + ' plans' : nCur ? '1 plan' : '', nAlt ? plural(nAlt, 'alternate') : ''].filter(Boolean).join(' + ') +
        (levels[0].version ? ' · v' + levels[0].version : '');
      levels.forEach(function (l, i) {
        current['floorplan:' + i] = l;
        lv += '<div class="d" data-level style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px"><span>' + esc(l.label || 'Plan ' + (i + 1)) +
          (l.modified ? ' · ' + esc(D.day(l.modified)) : '') + '</span>' +
          (live ? '<button class="b sm ghost" type="button" data-open="floorplan:' + i + '">Open</button>'
            : l.url && DRIVE_LINK.test(l.url) ? '<a class="b sm ghost" href="' + esc(l.url) + '" target="_blank" rel="noopener">Open</a>' : '') +
          '<button class="b sm ghost" type="button" data-copy="floorplan:' + i + '" aria-label="Copy the ' + esc(l.label || 'Plan ' + (i + 1)) + '\'s Drive link">' + I('copy') + 'Copy link</button></div>';
      });
    }
    var acts = '';
    if (cur && x.key === 'photos' && ctx.row.drive_folder) {
      acts += '<button class="b sm ghost" type="button" data-open-dir>' + I('folder') + 'Open folder</button>' +
        '<button class="b sm ghost" type="button" data-copy-dir aria-label="Copy the photos folder\'s Drive link">' + I('copy') + 'Copy link</button>';
    } else if (cur && !levels.length) acts += fileActs(ctx, x.key, cur, live);
    var step = stepLine(ctx, x);
    var cls = x.state === 'notStarted' || x.state === 'notUsed' ? ' none' : (x.state === 'fileOpen' || x.state === 'tickedNoFile') && !ctx.slim ? ' stale' : '';
    // the main control: the photos folder, or the one file (several plans: the menu lists each level)
    var main = !cur || levels.length ? null : x.key === 'photos' && ctx.row.drive_folder ? { open: 'photos' } : fileMain(cur, live);
    if (main && main.open === null) main = { open: x.key };
    return { done: x.state === 'done' && !side, has: !!(cur || x.file || x.older), title: x.label, html: tile(ctx, { key: x.key, title: x.label, icon: ICON[x.key] || 'file', cls: cls, main: main, acts: lv + acts,
      body: '<div class="d kt-st"><span class="chip ' + st[1] + '">' + esc(st[0]) + '</span></div>' +
        (file ? '<div class="d" data-kit-file>' + file + '</div>' : '') + (step ? '<div class="d" data-step>' + step + '</div>' : '') +
        (x.mismatch && !ctx.slim ? '<div class="d kmm"><span class="code" title="' + esc(x.mismatch.code) + '">' + esc((window.GVC_WORDS ? GVC_WORDS.check(x.mismatch.code) : x.mismatch.code)) + '</span> ' + esc(x.mismatch.text) + '</div>' : '') }) };
  }

  function rowsHtml(pieces, ctx, live) {
    var r = ctx.row, esc = ctx.esc, I = ctx.I, D = JP.drive;
    var t = global.GVC_KIT.track({ kind: r.kind, market: r.market, pieces: pieces, checklist: (r.asana || {}).checklist, match: r.match, fresh: global.GVC_DRIVE_RULES.freshOf(r) });
    current = {};
    var out = [], counted = 0, done = 0;
    // an agent sees a tile for each piece that exists and one line naming the rest (stage 11b: less is more)
    var unmade = [];
    var add = function (row, counts) { if (!row) return; if (ctx.slim && !row.has) unmade.push(row.title); else out.push(row.html); if (counts) { counted++; if (row.done) done++; } };
    t.rows.forEach(function (x) {
      var cur = newest(pieces[x.key], x.key);
      if (cur) current[x.key] = cur;
      if (x.key === 'openhouse' && !x.file && !x.older) return;   // only on a job that has had an open house (Matt, 11-10)
      if (PIECE_KEYS.indexOf(x.key) === -1) { add(trackRow(ctx, x, cur, pieces, live), x.state !== 'notUsed' && x.state !== 'tracked'); return; }
      var tools = pieceTools(ctx, x.key);
      if (tools) add(pieceRow(ctx, x.key, x.label, tools, pieces, live, x), true);
      // the seller package and its map follow the postcards; the track has no file of its own for them
      if (x.key === 'postcard' && pieceTools(ctx, 'seller')) add(pieceRow(ctx, 'seller', 'Seller Package', pieceTools(ctx, 'seller'), pieces, live, null), true);
    });
    var only = ctx.slim ? (unmade.length ? '<p class="soft" id="kitUnmade">Not made yet: ' + esc(unmade.join(', ')) + '.</p>' : '') : t.checklistOnly.length ? '<div class="ck-block"><h3>Checklist only</h3><ul>' + t.checklistOnly.map(function (s) {
      return '<li class="' + (s.done ? 'done' : '') + '"><span class="bx">' + (s.done ? I('check') : '') + '</span>' + esc(s.name) + (s.doneOn ? '<span class="w">' + esc(D.day(s.doneOn)) + '</span>' : '') + '</li>';
    }).join('') + '</ul></div>' : '';
    return { html: '<div class="kit">' + out.join('') + '</div>' + only, done: done, of: counted, all: judgeAll(ctx, pieces, live) };
  }

  /* a development's home with no folder of its own: its pieces are the development's, so the card says that and links there (ctx.parent: { slug, label }) */
  function withDev(ctx) { return ctx.parent && !ctx.row.drive_folder ? ctx.parent : null; }

  /* the Marketing card: every row at once, from last night's scan (no files when the folder isn't
     linked) until Drive is read here, then from Drive. inner: the floorplans, photos and posts below. */
  /* an agent has no Folder card: when this listing was moved to a fresh folder, the way back to the folder it had (never a
     closed listing's: fresh.own, D166) sits here */
  function earlierFiles(ctx) {
    var f = ctx.slim ? global.GVC_DRIVE_RULES.freshOf(ctx.row) : null;
    return f && f.own && DRIVE_LINK.test(f.earlierUrl || '') ? '<a class="b sm tap" data-earlier href="' + ctx.esc(asMe(f.earlierUrl)) + '" target="_blank" rel="noopener">Earlier files</a>' : '';
  }
  function html(ctx, inner) {
    var m = JP.drive.mode(ctx), dev = withDev(ctx);
    var there = dev ? '<p id="kitDev">Its pieces are with <a class="link" href="?dev=' + encodeURIComponent(dev.slug) + '">' + ctx.esc(dev.label) + '</a>.</p>' : '';
    // an agent reads that one line; everyone else keeps the tiles too, which say what Asana has ticked
    if (dev && ctx.slim) return '<div class="card" id="kitCard" data-open><div class="card-h"><div><h2>Marketing materials</h2></div></div>' + there + (inner || '') + '</div>';
    var x = rowsHtml(m === 'none' ? {} : (ctx.row.scan && ctx.row.scan.pieces) || {}, ctx, false);
    var note = dev ? '' : m === 'none' ? 'Link the job\'s Drive folder to see its files.' : m === 'checking' ? 'Checking Drive…' : m === 'live' ? 'Reading the folder…' : '';
    return '<div class="card" id="kitCard" data-open><div class="card-h"><div><h2>Marketing materials</h2>' + (ctx.slim ? '' : '<p>Each piece: made or not, up to date or not, and its files.</p>') + '</div>' +
      // someone who only opens the files gets no tally: their tiles are the pieces that exist, and a count of tracked steps would not match them
      (ctx.slim ? earlierFiles(ctx) : '<span class="chip" id="kitCount" title="The pieces tracked in Asana or made here">' + x.done + ' of ' + x.of + ' tracked done</span>') + '</div>' +
      there + (note ? '<p class="soft' + (m === 'none' ? '' : ' skel-wait') + '" data-reading>' + note + '</p>' : '') + (m === 'scan' ? '<p class="soft"><button class="linkb" type="button" data-connect-drive>Connect Drive</button> to open these files.</p>' : '') + '<div id="kitBody" tabindex="-1">' + x.html + '</div>' +
      '<p class="soft" id="kitMsg" role="status" style="font-size:13px;margin-top:8px">' + ctx.esc(JP.drive.msgs.kit || '') + '</p>' + (inner || '') + '</div>';
  }

  function wire(host, ctx) {
    if (withDev(ctx) && ctx.slim) return;
    var r = ctx.row, msg = host.querySelector('#kitMsg'), body = host.querySelector('#kitBody');
    bindDocument();
    var count = function (x) { var c = host.querySelector('#kitCount'); if (c) c.textContent = x.done + ' of ' + x.of + ' tracked done'; };
    /* not a type that opens inline: the stored Drive link, else File Explorer */
    var elsewhere = function (cur) {
      var stored = cur.url && /^https:\/\/drive\.google\.com\//.test(cur.url) ? cur.url : null;
      if (!stored) {
        var same = ((((r.scan || {}).pieces || {})[keyOf(cur)]) || []).filter(function (x) { return x.name === cur.name; })[0];
        if (same && /^https:\/\/drive\.google\.com\//.test(same.url || '')) stored = same.url;
      }
      if (stored) { global.open(asMe(stored), '_blank', 'noopener'); say(''); }
      else say('Open it from the folder in File Explorer.');
    };
    /* the one routine behind the menu's Open and the tile's main control (a button when Drive is live here) */
    var openCur = function (key) {
      var cur = current[key];
      if (!cur || !cur.path) return;
      // Drive through Google knows the file's own page: open that, never a downloaded copy
      if (DRIVE_LINK.test(cur.url || '')) { global.open(asMe(cur.url), '_blank', 'noopener'); say(''); return; }
      // a blob: URL runs with this site's origin, so only types that can't run script open inline
      if (!SAFE_EXT.test(cur.name)) { elsewhere(cur); return; }
      say('Opening the file…');
      JP.drive.timed(global.GVC_DRIVE.readJobFile(r.drive_folder, cur.path, { timeoutMs: JP.drive.ms() })).then(function (f) {
        if (f.type && !SAFE_TYPE.test(f.type)) { elsewhere(cur); return; }
        var typed = f.type ? f : new global.Blob([f], { type: TYPE_OF[(/\.([a-z0-9]+)$/i.exec(cur.name) || [])[1].toLowerCase()] });
        var u = global.URL.createObjectURL(typed);
        global.open(u, '_blank', 'noopener');
        global.setTimeout(function () { global.URL.revokeObjectURL(u); }, 60000);   // the new tab has it by then
        say('');
      }, function (e) { say(e.timeout ? JP.drive.FAIL : e.message); });
    };
    var hook = function () {
      wirePieces(ctx, body);
      body.querySelectorAll('[data-copy]').forEach(function (b) {
        b.addEventListener('click', function () {
          var cur = current[b.dataset.copy] || {};
          JP.drive.copyLink(r, cur.path || null, cur.url || null, msg).then(function () { JP.drive.msgs.kit = msg.textContent; });
        });
      });
      var dir = function () { return { drive_folder: r.drive_folder + '/' + photosDir(current.photos) }; };
      var openDir = function () {
        var u = dirUrl(lastTree, photosDir(current.photos));
        if (u) { global.open(asMe(u), '_blank', 'noopener'); say(''); return; }
        JP.drive.openWeb(dir(), say);
      };
      body.querySelectorAll('[data-open-dir]').forEach(function (b) { b.addEventListener('click', openDir); });
      body.querySelectorAll('[data-copy-dir]').forEach(function (b) {
        b.addEventListener('click', function () {
          JP.drive.copyLink(dir(), null, dirUrl(lastTree, photosDir(current.photos)), msg).then(function () { JP.drive.msgs.kit = msg.textContent; });
        });
      });
      body.querySelectorAll('[data-open]').forEach(function (b) { b.addEventListener('click', function () { openCur(b.dataset.open); }); });
      body.querySelectorAll('[data-tile-open]').forEach(function (b) {
        b.addEventListener('click', function () { if (b.dataset.tileOpen === 'photos') openDir(); else openCur(b.dataset.tileOpen); });
      });
      restoreFocus(body);
    };
    hook();
    if (JP.drive.mode(ctx) !== 'live') return;
    JP.drive.folder(ctx).then(function (x) {
      lastTree = x.tree;
      var out = rowsHtml(x.health.pieces, ctx, true);
      remember();   // an open menu closes with the redraw; focus goes back to the same tile
      body.innerHTML = out.html;
      var reading = host.querySelector('[data-reading]');
      if (reading) reading.remove();
      if (ctx.onSheet && body.isConnected) ctx.onSheet(out.all);   // a read that lands after a redraw paints nothing
      count(out);
      hook();
    }, function (e) {
      var reading = host.querySelector('[data-reading]');
      if (reading) { reading.className = 'fmsg'; reading.setAttribute('role', 'alert'); reading.textContent = e.timeout ? JP.drive.FAIL : e.message; }
    });
  }

  /* a piece's name in plain words, for the header's Update button */
  function nameOf(tool) { return tool === 'showsheet' ? 'showsheet' : NAME[tool] || tool; }
  JP.kit = { nameOf: nameOf, html: html, wire: wire, judge: judge, judgeAll: judgeAll, piecesHtml: piecesHtml, wirePieces: wirePieces, remember: remember, HELPER_MAKES: HELPER_MAKES, openRequest: openRequest, soldYet: soldYet };
})(window);
