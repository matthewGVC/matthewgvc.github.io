/* ============================================================
   JOB PAGE: the Marketing card (spec §2.7, S12, S16, D60, D74).

     GVC_JP.kit.html(ctx, inner)      the card: one quiet row per piece, in two columns: its icon, its name, one word or
                                      figure (30, Aug 26, Not made), and it opens in place. Open, a row holds all there
                                      is on the piece: when, what changed, the Asana step, the files with Open
                                      and Copy link, and for the owner Make, Update and Edit. A piece that isn't there
                                      yet is grey; with nothing to say about it, it doesn't open.
                                      Floorplan, Photos and Video: the file found on Drive against Asana's step (the
                                      track). Showsheet, Brochure, Postcard, Seller Package (with its map) and Signage:
                                      the row's word is the piece's (its date · Not made · Out of date; a file saved by hand on
                                      an open job, its date and "may be old") and is never said
                                      again inside: there, one line (made or updated, older versions), what changed, who
                                      ticked it in Asana, then its actions: Make / Update (the helper, 0017:
                                      [data-build], ctx.mayMake(tool), the newest request's state in [data-build-state]), Open
                                      and Copy link (the helper's PDF, else the file the track found), Edit (the
                                      owner's: it opens the piece's own tool).
                                      inner: { photos, floorplan, posts, files } the sections that open inside a row
                                      (photos.js, floorplans.js, posts.js, devfiles.js), HTML with their own hosts;
                                      postsWord and filesWord the figures of the last two.
     GVC_JP.kit.piecesHtml(ctx)       a pitch's Marketing card (Seller Package and Map)
     GVC_JP.kit.wire(host, ctx)       the card's controls; Drive's read repaints the rows
     GVC_JP.kit.wirePieces(ctx, host) the made PDFs' Copy link buttons (after each paint)

   Never a file's own name on the card: "Updated Dec 5", "Made Nov 3, A5, 6 older
   versions". The track's states: done (file and tick) · fileOpen (file, Asana open) ·
   tickedNoFile · notHere (ticked before the listing's fresh folder began) · notStarted · notUsed (signage in NYC: no row) · tracked (video, tracked only).
   Drawn from last night's scan at once, then live from Drive when it is connected here. Open
   goes to the file's own page on drive.google.com when Drive is read through Google, else shows
   it from Drive (desktop); Copy Drive link asks the helper (POST /drive-link), else uses the
   scan's stored link, else copies the G: path. The last row, Checklist, lists the pieces the track counts and the
   checklist-only steps (Advertising Spots, NYC's Just Listed Email), and counts them.
   ctx.doc is the showsheet's documents row; ctx.onSheet(result) hears each judgement (the
   page's Update button: "Update showsheet", "Update 2 out-of-date pieces").
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  // the rows in the order they are drawn, each kind with its own icon (Phosphor)
  var ICON = { photos: 'images', floorplan: 'blueprint', showsheet: 'file-text', video: 'video-camera', openhouse: 'door-open', brochure: 'book-open', postcard: 'mailbox',
    seller: 'presentation', signage: 'signpost', posts: 'megaphone', 'pitch-map': 'map-trifold', checklist: 'list-checks', files: 'folder' };
  // the track's keys whose rows are pieces made from the job (their status is the piece's)
  var PIECE_KEYS = ['showsheet', 'brochure', 'postcard', 'signage'];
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
      var ok = function (f) { return !f.archived && f.path && R.of(ctx.row).allowedInJob(f.path) && !R.isJunk(f.name); };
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
     (ctx.canAsk: Matt, 2026-12-11) sees Make, Update and Edit, on any device; an ops manager Make and Update for the showsheet
     (ctx.mayMake(tool): Matt, 2026-12-31), which first shows what will move (make-sheet.js); everyone else sees
     the status, Open and Copy Drive link. The map is still made in Map Studio.
     The tile says where the newest request is: waiting for the helper, being made, or why it couldn't. */
  var HELPER_MAKES = ['showsheet', 'brochure', 'postcard-listed', 'postcard-sold', 'seller', 'signage'];
  function requestOf(ctx, tool) {
    return (ctx.requests || []).filter(function (r) { return r && r.tool === tool; })
      .sort(function (a, b) { return a.asked_at < b.asked_at ? 1 : a.asked_at > b.asked_at ? -1 : 0; })[0] || null;
  }
  function openRequest(ctx, tool) { var r = requestOf(ctx, tool); return r && (r.status === 'waiting' || r.status === 'working') ? r : null; }
  /* the newest ask, when it failed and nothing has been made since (or null) */
  function failedRequest(ctx, tool, doc) {
    var r = requestOf(ctx, tool), at = Date.parse((doc && doc.built_at) || ((doc && doc.output) || {}).madeAt || 0) || 0;
    return r && r.status === 'failed' && (Date.parse(r.asked_at) || 0) > at ? r : null;
  }
  /* the line under the page's own buttons, where Update was pressed: a piece being made, or one that didn't get made, why, and the way to the
     place that answers it. The rows say the same, but they are folded away, and on a phone nobody saw them (Matt, 2026-12-29) */
  function askedHtml(ctx) {
    var mine = ctx.kind === 'dev' ? [] : HELPER_MAKES.filter(ctx.mayMake);
    if (!mine.length) return '';
    var esc = ctx.esc, busy = mine.filter(function (t) { return openRequest(ctx, t); });
    var said = mine.map(function (t) {
      var doc = docOf(ctx, t), r = failedRequest(ctx, t, doc);
      if (!r) return '';
      var why = r.message || 'It stopped.', page = t === 'showsheet' ? sheetHref(ctx) : pieceHref(ctx, t);
      return '<span class="act-fail" data-act-fail="' + esc(t) + '"><b>The ' + esc(nameOf(t)) + (doc && (doc.output || doc.built_at) ? ' wasn\'t updated.' : ' wasn\'t made.') + '</b> <span>' + esc(why) + '</span>' +
        (!ctx.canAsk ? sheetAsk(ctx, why) : /^Is "/.test(why) ? ' <a class="link" href="' + esc(page) + '">Answer it on the ' + esc(nameOf(t)) + '</a>' : '') + '</span>';
    }).join('');
    // only one being made is said to be: with the computer off or busy, an ask waits (the row's own word)
    var line = function (status, words) { var l = busy.filter(function (t) { return openRequest(ctx, t).status === status; }).map(nameOf); return l.length ? '<span>' + words + ' the ' + esc(l.join(' and the ')) + '. This page says when it is done.</span>' : ''; };
    return said + line('working', 'The helper is making') + line('waiting', 'Waiting for the helper to make');
  }
  /* somebody who can't open the tool, after a showsheet that couldn't be made: who answers it, and the way to ask for it instead */
  function sheetAsk(ctx, why) {
    return (/^Is "/.test(why) ? ' <span>Matt answers that.</span>' : /^Drive hasn't/.test(why) ? ' <span>Matt does that.</span>' : '') + (JP.asks.may(ctx) ? ' <button class="linkb" type="button" data-ask-for="showsheet">Request a change</button>' : '');
  }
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
    if (HELPER_MAKES.indexOf(tool) === -1 || !ctx.mayMake(tool) || ctx.kind === 'dev') return out;
    var r = failedRequest(ctx, tool, doc), open = openRequest(ctx, tool);
    if (open && open.status === 'working') out.line = 'The helper is making it now…';
    else if (open) out.line = 'Waiting for the helper (asked ' + timeOf(open.asked_at) + (open.asked_name ? ' by ' + open.asked_name : '') + ')';
    else if (r) out.line = 'The helper couldn\'t make it: ' + (r.message || 'it stopped.');
    if (out.line) out.line = '<div class="d" data-build-state="' + esc(tool) + '">' + esc(out.line) + '</div>';
    if (s.state !== 'stale' && s.state !== 'none' && s.state !== 'added') {
      if (!ctx.canAsk && JP.asks.may(ctx)) out.btn = '<button class="b sm ghost" type="button" data-ask-for="' + esc(tool) + '">Request a change</button>';
      return out;
    }
    var never = ctx.canAsk ? '' : JP.makeSheet.never(ctx);
    if (never) { out.line += '<div class="d" data-build-state="' + esc(tool) + '">' + esc(never) + '</div>'; return out; }
    if (!ctx.row.drive_folder) {
      out.line += '<div class="d" data-build-state="' + esc(tool) + '">Link the Drive folder so the helper can make it.</div>';
      return out;
    }
    var label = open ? (open.status === 'working' ? 'Making…' : 'Waiting for the helper') : s.state === 'stale' ? 'Update ' + (name || 'showsheet') : 'Make ' + (name || 'showsheet');
    // a file a person added is replaced when one is made here: said before the press, by name
    if (s.state === 'added' && ctx.canAsk) out.line += '<div class="d" data-build-moves="' + esc(tool) + '">' + esc('Making one here moves ' + addedFiles(doc).join(', ') + ' to Archive.') + '</div>';
    out.btn = '<button class="b sm ' + (s.state === 'added' || (!ctx.canAsk && JP.makeSheet.isOpen(ctx)) ? 'ghost' : 'primary') + '" type="button" data-build="' + esc(tool) + '"' + (open ? ' disabled' : '') + (ctx.canAsk ? '' : ' aria-expanded="' + JP.makeSheet.isOpen(ctx) + '"') + '>' + esc(label) + '</button>';
    if (!ctx.canAsk && !open) out.line += JP.makeSheet.html(ctx);
    return out;
  }

  /* ---------- the pieces' records (Slice 5: spec S16) ----------
     Each piece made from the job: the Showsheet, the Brochure, the Postcards (Just Listed and
     Just Sold), the Seller Package and its Map (a pitch's Seller and Map on its own page), and
     the Signage. Same words and buttons for each; Make / Open / Rebuild. A teammate sees the status, Open and Copy link, never Make. */
  var TOOLS_OF = { brochure: ['brochure'], postcard: ['postcard-listed', 'postcard-sold'], signage: ['signage'] };
  var NAME = { brochure: 'brochure', 'postcard-listed': 'Just Listed postcard', 'postcard-sold': 'Just Sold postcard', seller: 'seller package', 'pitch-map': 'map',
    signage: 'sign' };
  var DIR = { brochure: 'brochure', 'postcard-listed': 'postcard', 'postcard-sold': 'postcard', seller: 'seller-package', 'pitch-map': 'map-studio',
    signage: 'signage' };
  // postcards share one folder (which card a file is can't be told); pitch pieces have no kit folder
  var FOLDER_KEY = { brochure: 'brochure', signage: 'signage' };
  var CUT = 'Doesn\'t all fit';   // a made PDF with text cut off or left off, on its row
  var TIDY = 'Old one not archived';   // an older version the desktop app couldn't move (leftLines), on its row
  /* the names of the files a person added and marked current (0096): one version, whatever how many */
  function addedFiles(doc) { var o = (doc && doc.output) || {}; return o.via === 'added' ? (Array.isArray(o.files) && o.files.length ? o.files.map(function (f) { return f.name; }) : [o.name]).filter(Boolean) : []; }
  /* may this person say which file is current, here and now (add-files.js) */
  function marking(ctx, tool) { return !!(JP.addFiles && JP.addFiles.may(ctx) && JP.drive.mode(ctx) === 'live' && JP.addFiles.tools(ctx).indexOf(tool) !== -1); }
  function current_(s) { return s.state === 'fresh' || s.state === 'stale' || s.state === 'added'; }
  function untidy(ctx, out) { return !ctx.slim && !!out && Array.isArray(out.left) && out.left.some(function (l) { return !l || l.why !== 'new'; }); }   // one that came while it was being made is nothing to tidy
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
      var ok = function (f) { return !f.archived && f.path && R.of(ctx.row).allowedInJob(f.path) && !R.isJunk(f.name); };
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
  function photosDir(cur, own) {
    var at = String((cur && cur.path) || ''), name = '/' + ((cur && cur.name) || '');   // Drive allows a slash in a file's own name
    var segs = name !== '/' && at.slice(-name.length) === name ? at.slice(0, -name.length).split('/') : at.split('/').slice(0, -1);
    if (own && segs.length) return segs.join('/');   // an agent's link goes to the finished set itself, not to the raw photos beside it
    for (var i = 0; i < segs.length; i++) if (/^photos$/i.test(segs[i])) return segs.slice(0, i + 1).join('/');
    return segs.length ? segs.join('/') : 'Photos';
  }
  /* a folder's Drive link in the live tree ('Photos/Edits'), or null */
  function dirUrl(tree, rel) {
    var node = tree, left = String(rel || '');
    while (node && left) {   // a folder's own name can hold a slash too ("10/12 shoot"): the longest name that fits is the folder
      node = (node.children || []).filter(function (c) { return c.kind === 'directory' && (left + '/').indexOf(c.name + '/') === 0; }).sort(function (a, b) { return b.name.length - a.name.length; })[0];
      if (node) left = left.slice(node.name.length + 1);
    }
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
  /* the reason a piece is out of date; the row itself says that it is */
  function reasonOf(s) { return s.state === 'stale' ? 'Changed on the job since it was made: ' + global.GVC_STALE.words(s.changes) : ''; }
  /* what stayed in the piece's folder when it was made (helper/pdf/archive.js): an older file that couldn't be moved to Archive.
     It is the record of that making, so it stays until the piece is made again, and says so. The editors' to tidy, so an agent isn't told */
  function leftLines(ctx, tool, out) {
    var left = (out && Array.isArray(out.left) && out.left) || [];
    if (ctx.slim || !left.length) return '';
    var say = function (t) { return '<div class="d" data-piece-left="' + ctx.esc(tool) + '">' + ctx.esc(t) + '</div>'; };
    var names = function (why) { return left.filter(function (l) { return l && l.name && (l.why === 'changed' || l.why === 'new' ? l.why : '') === why; }).map(function (l) { return l.name; }).join(', '); };
    var stuck = names(''), changed = names('changed'), late = names('new'), more = +out.leftMore || 0, clears = ' Move it in Drive. This note clears the next time it\'s made.';
    return (left.some(function (l) { return l && l.why === 'unread'; }) ? say('When it was made, its folder couldn\'t be checked for older versions. Look in Drive.') : '') +
      (stuck ? say('When it was made, this couldn\'t be moved to Archive: ' + stuck + (more ? ' and ' + more + ' more' : '') + '.' + clears) : '') +
      (changed ? say('Changed since it was made, so it wasn\'t moved to Archive: ' + changed + '.' + clears) : '') +
      (late ? say('Saved after it was asked for, so it stayed: ' + late + '.') : '');
  }
  /* one piece's line and its way in. The row says the piece's word (its date, Not made, Out of date), so the line never repeats it: when it
     was made and how many older versions, and what changed. named: this row holds two pieces (the two postcards, the Seller Package and its
     map) and one is there, so each line starts with its name and says if it isn't made. */
  function pieceBits(ctx, tool, s, extra, named) {
    var esc = ctx.esc, doc = docOf(ctx, tool), out = (doc && doc.output) || null, name = NAME[tool] || tool;
    var head = name.charAt(0).toUpperCase() + name.slice(1), lines = '';
    var piece = function (text, made) {
      return '<div class="d" data-piece-line="' + esc(tool) + '"' + (made ? ' data-piece-made="' + esc(tool) + '"' : '') + '>' + (named ? esc(head) + ': ' + text.charAt(0).toLowerCase() + text.slice(1) : text) + '</div>'; };
    if (tool === 'postcard-sold' && !soldYet(ctx) && s.state === 'none') return { lines: named ? piece('Once the job is sold') : '', act: '', url: null, at: 0, linked: false, made: false };
    var got = DRIVE_LINK.test(String((out && out.url) || '')) ? out.url : null;   // the PDF in Drive, if the helper wrote one
    var at = Date.parse((doc && doc.built_at) || (out && out.madeAt) || 0) || 0;   // the same date buildBits reads
    if (out && s.state === 'added') {
      var on = dayOf(ctx, out.madeAt || doc.built_at);
      lines = piece(esc(['Added' + (on ? ' ' + on : '') + (out.by ? ' by ' + out.by : ''), extra].filter(Boolean).join(', ')), true);
    } else if (out && (s.state === 'fresh' || s.state === 'stale')) {
      var when = dayOf(ctx, out.madeAt || doc.built_at), paper = String(out.paper || '').toUpperCase();
      lines = piece(esc(['Made' + (when ? ' ' + when : ''), paper === 'LETTER' ? 'Letter' : paper, out.via === 'print' ? 'printed by hand' : '', extra].filter(Boolean).join(', ')), true);
    } else if (named) lines = piece(s.state === 'none' ? 'Not made yet' : s.state === 'stale' ? 'Out of date' : 'On Drive');
    var why = reasonOf(s);
    if (s.state === 'untracked' && !ctx.docsUnread) lines += '<div class="d" data-piece-unsure="' + esc(tool) + '">' + esc(global.GVC_STALE.UNSURE) + '</div>';
    var pick = s.state === 'untracked' && marking(ctx, tool) ? '<button class="b sm ghost" type="button" data-mark-piece="' + esc(tool) + '">Mark the current one</button>' : '';
    if (why) lines += '<div class="d" data-piece-why="' + esc(tool) + '">' + esc(why) + '</div>';
    // text the made PDF had no room for: said to everyone, as the PDF may be sent on
    var cut = out && (s.state === 'fresh' || s.state === 'stale') ? global.GVC_PIECEJOB.cutWords(doc, ctx.canAsk) : '';
    if (cut) lines += '<div class="d" data-piece-cut="' + esc(tool) + '">' + esc(cut) + '</div>';
    var shown = !!out && current_(s);
    if (shown) lines += leftLines(ctx, tool, out);
    // the made PDF: Open and Copy Drive link, the same two buttons as the Marketing track's files, for everyone
    var get = got && current_(s) && out.via !== 'print'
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
      return { lines: lines + b.line, act: b.btn + get + open + pick, url: got && get ? got : null, at: at, linked: !!get, made: lines.indexOf('data-piece-made') !== -1, cut: !!cut, untidy: shown && untidy(ctx, out) };
    }
    // the map: made by a person in Map Studio; a teammate gets the file or asks Matt
    var flags = { linked: !!get, made: lines.indexOf('data-piece-made') !== -1, url: got && get ? got : null, at: at, untidy: shown && untidy(ctx, out) };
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
  /* ---------- a row ----------
     A disclosure button (fold.js) and what it opens. o: { key, title, val, cls: '' | ' soon' (the value's colour), stale, off (not there
     yet), body, acts, slot (what another module draws inside it), into (a row that is not there yet opens for its slot), pitch }.
     A row with nothing inside for this person is plain text. */
  /* of these four, the ones that are made stand first, as small pictures: the same button and the same panel, the panel opening under them all.
     One not made yet is a row with the rest, so there is never an empty frame */
  var PICS = ['photos', 'showsheet', 'floorplan', 'video'];
  function row(ctx, o) {
    var esc = ctx.esc, fold = (o.pitch ? 'kit-pitch-' : 'kit-') + o.key, more = !!(o.body || o.acts || (o.tail && o.tail.opens) || (o.slot && (!o.off || o.into)));
    var line = '<i class="ph ph-' + ICON[o.key] + '" aria-hidden="true"></i><b>' + esc(o.title) + '</b><span class="ln-v' + (o.cls || '') + '"' + (o.id ? ' id="' + o.id + '"' : '') + '>' + esc(o.val) + '</span>';
    var cls = 'ln kt-row' + (o.off ? ' off' : '');
    if (!o.pitch && !o.off && PICS.indexOf(o.key) !== -1) {
      cls = 'kt-row kt-tile';
      line = '<span class="kt-pic' + (o.key === 'photos' ? '' : ' fit') + '" aria-hidden="true"><i class="ph ph-' + (o.key === 'video' ? 'play' : ICON[o.key]) + '"></i>' + (o.pic || '') + '</span><b>' + esc(o.title) + '</b><span class="ln-v' + (o.cls || '') + '">' + esc(o.val) + '</span>';
    }
    return '<div class="kt' + (o.stale ? ' stale' : '') + '" data-kit="' + esc(o.key) + '">' +
      (more ? '<button class="' + cls + '" type="button"' + JP.fold.attrs(fold) + '>' + line + (cls.indexOf('kt-tile') === -1 ? '<i class="ph ph-caret-right ln-go" aria-hidden="true"></i>' : '') + '</button>' : '<div class="' + cls + '">' + line + '</div>') +
      JP.fold.panel(more ? fold : fold + '-off', (o.body ? '<div class="kt-body">' + o.body + '</div>' : '') + (o.acts ? '<div class="kt-menu">' + o.acts + '</div>' : '') +
        (o.slot !== undefined ? '<div class="kt-slot" data-slot="' + esc(o.key) + '">' + o.slot + '</div>' : '') + (o.tail ? o.tail.html : ''), false, ' class="kt-in"') + '</div>';
  }
  /* two columns read down the first, then down the second; one on a phone, in the same order */
  function columns(rows) {
    var half = Math.ceil(rows.length / 2);
    return '<div class="kit ln-2"><div>' + rows.slice(0, half).join('') + '</div><div>' + rows.slice(half).join('') + '</div></div>';
  }
  /* the row's word for a piece that is there: when it was made or last saved */
  function dayOf(ctx, v) { return (v && ctx.W.fmtDay(typeof v === 'number' ? new Date(v).toISOString() : v)) || ''; }   // with its year when that isn't this one
  function dayWord(ctx, v) { return dayOf(ctx, v) || 'On Drive'; }

  /* the small picture itself: the home's photo as our lists show it, and on a computer with Drive connected the showsheet's first page and the plan, read from Drive.
     Without one the icon under it is what shows */
  function picOf(ctx, key, live) {
    var P = global.GVC_PHOTO, whole = (ctx.row.de || {}).cover, at = key === 'photos' && P ? P.src(whole, 480) : '', cur = current[key];
    if (at) return '<img src="' + ctx.esc(at) + '" alt="" data-whole="' + ctx.esc(whole) + '" loading="lazy" onerror="var w=this.dataset.whole;if(w){delete this.dataset.whole;this.src=w}else this.remove()">';   // no small copy yet: Elliman's own
    if (!live || !cur || !cur.path || !/\.(jpe?g|png|webp|pdf)$/i.test(cur.name || '') || !JP.photos.small || (/(^|\/)(photos?|pictures)\//i.test(cur.path) && global.GVC_DRIVE_RULES.of(ctx.row).privateName(cur.path)) || global.matchMedia('(max-width:720px)').matches) return '';
    return JP.photos.small(ctx, cur.path);
  }

  /* one row of a pitch's card: its pieces' lines and actions, nothing when none applies */
  function pitchRow(ctx, key, title, tool) {
    var s = judgeTool(ctx, tool, {}, false);
    if (!s) return '';
    var b = pieceBits(ctx, tool, s, '');
    return row(ctx, { key: key, pitch: true, title: title, val: s.state === 'stale' ? 'Out of date' : s.state === 'none' ? 'Not made' : b.cut ? CUT : b.untidy ? TIDY : dayWord(ctx, b.at), cls: s.state === 'stale' || b.cut || b.untidy ? ' soon' : '', off: s.state === 'none', body: b.lines, acts: b.act });
  }
  /* a pitch's Pieces card: its Seller Package and Map (a listing's pieces are rows of its Marketing card) */
  function piecesHtml(ctx) {
    if (!global.GVC_STALE || !global.GVC_PIECEJOB || ctx.kind !== 'pitch') return '';
    var rows = [pitchRow(ctx, 'seller', 'Seller Package', 'seller'), pitchRow(ctx, 'pitch-map', 'Map', 'pitch-map')].filter(Boolean);
    if (!rows.length) return '';
    return '<div class="card" id="piecesCard" data-collapse="off"><div class="card-h"><div><h2>Marketing</h2></div></div>' + columns(rows) + '</div>';
  }
  /* the Copy Drive link buttons of the pieces the helper made (the rows are repainted, so this runs after each paint) */
  function wirePieces(ctx, host) {
    host = host || document.getElementById('piecesHost');
    if (!host) return;
    host.querySelectorAll('[data-piece-copy]').forEach(function (b) {
      b.addEventListener('click', function () {
        var doc = docOf(ctx, b.dataset.pieceCopy), url = doc && doc.output && doc.output.url;
        if (!DRIVE_LINK.test(String(url || ''))) return;
        var el = document.getElementById('kitMsg');
        JP.drive.copy(url, 'Copied the Drive link.', el, b).then(function () { if (el) JP.drive.msgs.kit = el.textContent; });
      });
    });
    host.querySelectorAll('[data-mark-piece]').forEach(function (b) { b.addEventListener('click', function () { JP.addFiles.open(ctx, b.dataset.markPiece); }); });
    restoreFocus(host);
  }

  /* ---------- focus ----------
     A redraw (the live Drive read, the request poll's render()) gives focus back to the row that held it, else to the card. */
  var pending = null;
  function remember() {
    pending = null;
    if (typeof document === 'undefined') return;
    var a = document.activeElement, root = a && a.closest ? a.closest('#kitBody, #piecesHost') : null;
    if (!root || a.closest('[data-slot]')) return;   // inside a slot: the same control comes back with it (wire)
    var t = a.closest('.kt');
    pending = { root: root.id, key: t ? t.dataset.kit : null };
  }
  function restoreFocus(root) {
    var p = pending;
    if (!p || !root || root.id !== p.root) return;
    pending = null;
    var el = [].filter.call(root.querySelectorAll('button.kt-row'), function (x) { return x.parentNode.dataset.kit === p.key; })[0] || (root.id === 'kitBody' ? root : null);
    if (el) el.focus({ preventScroll: true });
  }
  /* ---------- the Marketing card: one row per piece (Matt, 11-03) ----------
     Never a file's own name: a date and a count say which file it is. */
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
    var esc = ctx.esc;
    if (ctx.slim || !x.step) return '';   // an agent reads what is made and opens it; the Asana step and its mismatch are the editors' (stage 11b)
    return 'Asana: ' + esc(x.step.name) + (x.step.done ? ', ticked' + (x.step.doneOn ? ' ' + esc(dayOf(ctx, x.step.doneOn)) : '') + (x.step.who ? ' by ' + esc(x.step.who) : '') : ', open');
  }
  /* what Asana says of the piece, and where the two disagree: the editors'. For one that isn't there, only a tick or a disagreement is worth opening a row for */
  function asanaLines(ctx, x, has) {
    var esc = ctx.esc, step = x && (has || (x.step && x.step.done)) ? stepLine(ctx, x) : '';
    return (step ? '<div class="d" data-step>' + step + '</div>' : '') +
      (x && x.mismatch && !ctx.slim ? '<div class="d kmm"><span class="code" title="' + esc(x.mismatch.code) + '">' + esc((window.GVC_WORDS ? GVC_WORDS.check(x.mismatch.code) : x.mismatch.code)) + '</span> ' + esc(x.mismatch.text) + '</div>' : '');
  }
  /* a piece's row: its tools' lines and buttons, then Open and Copy Drive link for the file the
     track found when the helper's record has no Drive link of its own. done: every tool made and
     up to date (the Just Sold postcard only once the job is sold). */
  function pieceRow(ctx, key, title, tools, pieces, live, x) {
    var esc = ctx.esc, lines = '', acts = '', any = false, done = true, cutOff = false, messy = false, linked = false, made = false, cur = x ? current[key] : null, stale = false, asked = '', at = 0, there = false;
    var older = x ? olderWords(x.older) : '', named = false;
    var judged = tools.map(function (t) {
      var s = judgeTool(ctx, t, pieces, live), doc = s && docOf(ctx, t);
      // a file on Drive the workspace never recorded (made before it kept track) is not "Not made yet"
      // (unless it is the other tool's own file: the Just Sold card says nothing of the Just Listed one)
      var others = cur && tools.some(function (o) { return o !== t && (((docOf(ctx, o) || {}).output || {}).name === cur.name || addedFiles(docOf(ctx, o)).indexOf(cur.name) !== -1); });
      if (s && s.state === 'none' && cur && !others && t !== 'postcard-sold') s = { state: 'untracked', changes: [] };
      if (tools.length > 1 && (cur || (doc && doc.output && s && current_(s)))) named = true;
      return s;
    });
    tools.forEach(function (t, i) {
      var s = judged[i];
      if (!s) return;
      var b = pieceBits(ctx, t, s, made ? '' : older, named);
      lines += b.lines; acts += b.act; any = true;
      if (s.state === 'stale') stale = true;
      if (b.made && b.at > at) at = b.at;
      var q = ctx.mayMake(t) ? openRequest(ctx, t) : null;
      if (q) asked = q.status === 'working' ? 'Being made' : 'Waiting';
      if (s.state === 'untracked') there = true;   // last night's scan proves the file, even where this read of Drive didn't list it
      if (b.linked) linked = true;
      if (b.cut) cutOff = true;
      if (b.untidy) messy = true;
      if (b.made) made = true;
      if (!(t === 'postcard-sold' && !soldYet(ctx) && s.state === 'none') && s.state !== 'fresh' && s.state !== 'added' && s.state !== 'untracked') done = false;
    });
    if (!any) return null;
    if (cur && !linked) {
      if (!made) lines += '<div class="d" data-kit-file>' + esc([cur.modified ? 'Updated ' + dayOf(ctx, cur.modified) : 'On Drive', older].filter(Boolean).join(', ')) + '</div>';
      acts += fileActs(ctx, key, cur, live);
    }
    // out of date is for everyone; what only Asana's step disagrees with is the editors'
    var has = !!cur || made || there;
    // saved by hand: nobody can say it is current, and on a finished job nobody sends it
    var unsure = there && !made && !ctx.docsUnread && !ctx.W.isArchived(ctx.row);
    return { title: title, done: done, has: has, html: function (slot) { return row(ctx, { key: key, pic: key === 'showsheet' ? picOf(ctx, key, live) : '', title: title, stale: stale || (!ctx.slim && !!x && (x.state === 'fileOpen' || x.state === 'tickedNoFile')), off: !has && !asked && !stale,
      val: asked || (stale ? 'Out of date' : !has ? 'Not made' : cutOff ? CUT : messy ? TIDY : dayWord(ctx, at || (cur && cur.modified)) + (unsure ? ', may be old' : '')), cls: (stale || cutOff || messy) && !asked ? ' soon' : '', acts: ctx.slim && !has ? '' : acts, slot: slot,
      body: ctx.slim && !has ? '' : lines + asanaLines(ctx, x, has) }); } };
  }

  /* a storage or parking picture alone is not the home's photos: true when every current photo's name says it is one. `total` is how many
     there are, where the scan kept only the newest few: with some unseen, nobody can tell, so false */
  function sideOnly(files, total) {
    var ph = global.GVC_KIT.realFiles(files, 'photos').filter(function (f) { return !f.archived && IMG.test(f.name || ''); });
    return ph.length > 0 && !(total > ph.length) && ph.every(function (f) { return /\b(storage|parking)\b/i.test(String(f.name).replace(/_/g, ' ')); });
  }
  /* how many finished photos last night's scan counted */
  function usableIn(ctx) { var c = ((((ctx.row.scan || {}).health || {}).counts || {}).photos || {}); return +(c.usable != null ? c.usable : c.edited) || 0; }
  /* a row with no piece made from the job (floorplan, photos, video): the track's state, its file's
     date and count, and its buttons */
  function trackRow(ctx, x, cur, pieces, live) {
    var esc = ctx.esc, I = ctx.I;
    var when = function (f) { return f && f.modified ? 'Updated ' + dayOf(ctx, f.modified) : 'On Drive'; };
    var file = '', side = false, val = '';
    if (x.key === 'photos' && x.file) {
      // last night's scan keeps only the newest few photos: its own count of the usable ones says how many
      // (Selects + Finals or Edits, GVC_HEALTH; a scan made before it has only edited)
      var counted = usableIn(ctx);
      var n = !live && +counted ? +counted : global.GVC_KIT.realFiles(pieces.photos, 'photos').filter(function (f) { return !f.archived && IMG.test(f.name || ''); }).length;
      file = esc(when(x.file));
      val = n ? String(n) : '';
      side = x.state === 'done' && sideOnly(pieces.photos, n);
      if (side) val = 'Storage only';
    } else if (x.key === 'openhouse' && x.file) {
      // the open house folder holds several pieces (e-invite, trifold, flyer): its current PDFs, not "older versions"
      var nOh = global.GVC_KIT.realFiles(pieces.openhouse, 'openhouse').filter(function (f) { return !f.archived; }).length || 1;
      file = esc([when(x.file), plural(nOh, 'PDF')].join(', ')); val = String(nOh);
    } else if (x.file || x.older) file = esc([x.file ? when(x.file) : 'No current file', olderWords(x.older)].filter(Boolean).join(', '));
    var several = x.key === 'openhouse' ? global.GVC_KIT.realFiles(pieces.openhouse, 'openhouse').filter(function (f) { return !f.archived; }) : [];
    var levels = x.key === 'floorplan' && cur ? planLevels(pieces.floorplan) : [], lv = '';
    if (levels.length === 1) {   // one plan: Open is that plan (its branded render), not the newest file
      cur = current.floorplan = levels[0];
      file = esc([when(cur), olderWords(x.older)].filter(Boolean).join(', '));
      levels = []; val = '1';
    }
    // several current open house pieces: each has its own Open, named by the folder it is in
    if (several.length > 1) {
      levels = several.slice(0, 6).map(function (f) { var d = String(f.path || '').split('/').slice(0, -1).pop() || ''; return Object.assign({}, f, { label: /^open ?house/i.test(d) || !d ? 'Open house piece' : d }); });
      levels.forEach(function (l, i) { var same = levels.filter(function (m) { return m.label === l.label; }); if (same.length > 1) l.nth = same.indexOf(l) + 1; });
      levels.forEach(function (l) { if (l.nth) l.label += ' ' + l.nth; });
    } else if (levels.length) {
      var nCur = levels.filter(function (l) { return !l.alternate; }).length, nAlt = levels.length - nCur;
      val = String(nCur || nAlt);
      // the row says how many plans there are
      file = [levels[0].version ? 'Version ' + levels[0].version : '', nAlt ? plural(nAlt, 'alternate') : '', olderWords(x.older)].filter(Boolean).join(', ');
    }
    if (levels.length) {
      levels.forEach(function (l, i) {
        var k = x.key + ':' + i;
        current[k] = l;
        lv += '<div class="d" data-level style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px"><span>' + esc(l.label || 'Plan ' + (i + 1)) +
          (l.modified ? ' · ' + esc(dayOf(ctx, l.modified)) : '') + '</span>' +
          (live ? '<button class="b sm ghost" type="button" data-open="' + k + '">Open</button>'
            : l.url && DRIVE_LINK.test(l.url) ? '<a class="b sm ghost" href="' + esc(l.url) + '" target="_blank" rel="noopener">Open</a>' : '') +
          '<button class="b sm ghost" type="button" data-copy="' + k + '" aria-label="Copy the ' + esc(l.label || 'Plan ' + (i + 1)) + '\'s Drive link">' + I('copy') + 'Copy link</button></div>';
      });
    }
    var acts = '';
    if (cur && x.key === 'photos' && ctx.row.drive_folder) {
      acts += '<button class="b sm ghost" type="button" data-open-dir>' + I('folder') + 'Open photos</button>' +   // the header's Open folder is the listing's own
        
        '<button class="b sm ghost" type="button" data-copy-dir aria-label="Copy the photos folder\'s Drive link">' + I('copy') + 'Copy link</button>';
    } else if (cur && !levels.length) acts += fileActs(ctx, x.key, cur, live);
    var has = !!(cur || x.file || x.older);
    // not there yet, but something is behind it: Make Floorplan or a version written down, the photos that aren't finished ones, a hero or a pick
    var unfinished = x.key === 'photos' && !has && !ctx.slim && JP.photos.any(ctx, live ? lastTree : null);
    var into = !ctx.slim && (x.key === 'floorplan' ? ctx.canAsk || JP.floorplans.known(ctx.row) : unfinished || (x.key === 'photos' && !!(ctx.row.photo_hero || (ctx.row.photo_order || []).length)));
    return { title: x.label, done: x.state === 'done' && !side, has: has, html: function (slot) { return row(ctx, { key: x.key, pic: has ? picOf(ctx, x.key, live) : '', title: x.label, stale: (x.state === 'fileOpen' || x.state === 'tickedNoFile') && !ctx.slim, off: !has,
      val: !has ? (x.key === 'photos' && JP.photos.selectsOnly(ctx, live ? lastTree : null) ? 'Selects only' : unfinished && !(!live && usableIn(ctx)) ? 'None finished' : moved(ctx, live) ? (ctx.row.folder_state === 'broken' ? 'Folder moved' : 'Can\'t be read') : 'None yet') : val || (cur || x.file ? dayWord(ctx, (cur || x.file).modified) : 'Older only'), acts: ctx.slim && !has ? '' : lv + acts, slot: slot, into: into, tail: JP.videoLine ? JP.videoLine.tail(ctx, x.key, x.file || cur, x.key === 'video' ? global.GVC_KIT.realFiles(pieces.video, 'video').filter(function (f) { return !f.archived; }) : null) : null,   // the shoot, the footage and the OK: for an agent too, file or not
      body: ctx.slim && !has ? '' : (x.state === 'notHere' ? '<div class="d kt-st">Not in this folder yet</div>' : '') + (file ? '<div class="d" data-kit-file>' + file + '</div>' : '') + asanaLines(ctx, x, has) }); } };
  }

  function isAdded(d, row) {
    try { return !!global.GVC_STALE && global.GVC_STALE.added(d, row); }
    catch (e) { return false; }   // as in judge: never takes the page down (a browser may hold an older piece-stale.js for a while, too)
  }
  /* the files marked as one version count as one, and it is the one Open uses: a design file or the back of a card is not an older version, nor
     the newest file. Looked for by name: last night's scan keeps no ids */
  function oneVersion(ctx, pieces) {
    var out = Object.assign({}, pieces), drop = {};
    ['showsheet', 'brochure', 'postcard-listed', 'postcard-sold', 'signage'].forEach(function (t) {
      var d = docOf(ctx, t), names = isAdded(d, ctx.row) ? addedFiles(d) : [], key = t.replace(/-.*/, '');
      if (names.length > 1 && (out[key] || []).some(function (f) { return !f.archived && f.name === d.output.name; })) names.forEach(function (n) { if (n !== d.output.name) (drop[key] = drop[key] || []).push(n); });
    });
    Object.keys(drop).forEach(function (key) { out[key] = out[key].filter(function (f) { return f.archived || drop[key].indexOf(f.name) === -1; }); });
    return out;
  }

  /* slots: the sections that open inside a row. A repaint passes none ({}): wire() then puts the ones already on the page back in place */
  var drawn = null;   // the pieces the rows were last drawn from: last night's, or Drive's own
  function rowsHtml(pieces, ctx, live, slots) {
    var r = ctx.row, esc = ctx.esc, I = ctx.I;
    slots = slots || {};
    pieces = oneVersion(ctx, pieces);
    var t = global.GVC_KIT.track({ kind: r.kind, market: r.market, pieces: pieces, checklist: (r.asana || {}).checklist, match: r.match, fresh: global.GVC_DRIVE_RULES.freshOf(r) });
    current = {}; drawn = { id: r.id, pieces: pieces, live: live };
    var by = {}, made = 0, steps = [];
    var add = function (key, row, counts) { if (!row) return; by[key] = row.html(slots[key]); if (row.has) made++; if (counts) steps.push({ name: row.title, done: row.done }); };
    t.rows.forEach(function (x) {
      var cur = newest(pieces[x.key], x.key);
      if (cur) current[x.key] = cur;
      if (x.key === 'openhouse' && !x.file && !x.older) return;   // only on a job that has had an open house (Matt, 11-10)
      if (PIECE_KEYS.indexOf(x.key) === -1) { add(x.key, trackRow(ctx, x, cur, pieces, live), x.state !== 'notUsed' && x.state !== 'tracked'); return; }
      var tools = pieceTools(ctx, x.key);
      if (tools) add(x.key, pieceRow(ctx, x.key, x.label, tools, pieces, live, x), true);
      // the seller package and its map; the track has no file of its own for them
      if (x.key === 'postcard' && pieceTools(ctx, 'seller')) add('seller', pieceRow(ctx, 'seller', 'Seller Package', pieceTools(ctx, 'seller'), pieces, live, null), true);
    });
    if (slots.posts !== undefined) by.posts = row(ctx, { key: 'posts', title: 'Social posts', val: slots.postsWord || 'None yet', off: !slots.postsWord, id: 'postsCount', slot: slots.postsWord ? slots.posts : '' });
    // the checklist, the editors': the pieces the track counts, then the steps only Asana's checklist has (the same step twice is one), what is
    // still open first. The figure counts what it lists
    var last = [];
    if (!ctx.slim) {
      t.checklistOnly.forEach(function (s) {
        var had = steps.filter(function (x) { return x.name === s.name; })[0];
        if (!had) steps.push({ name: s.name, done: s.done, doneOn: s.doneOn }); else if (!s.done) had.done = false;
      });
      var open = steps.filter(function (s) { return !s.done; }), done = steps.filter(function (s) { return s.done; });
      last.push(row(ctx, { key: 'checklist', title: 'Marketing checklist', val: done.length + ' of ' + steps.length + ' done', id: 'kitCount', body: '<div class="ck-block"><ul>' + open.concat(done).map(function (s) {
        return '<li class="' + (s.done ? 'done' : '') + '"><span class="bx">' + (s.done ? I('check') : '') + '</span>' + esc(s.name) + '<span class="sr">' + (s.done ? ', done' : ', open') + '</span>' + (s.done && s.doneOn ? '<span class="w">' + esc(dayOf(ctx, s.doneOn)) + '</span>' : '') + '</li>';
      }).join('') + '</ul></div>' }));
    }
    if (slots.files) last.push(row(ctx, { key: 'files', title: 'More in the Drive folder', val: slots.filesWord || '', slot: slots.files }));
    var isPic = function (k) { return PICS.indexOf(k) !== -1 && /\bkt-tile\b/.test(by[k] || ''); };
    var pics = PICS.filter(isPic).map(function (k) { return by[k]; }).join('');
    var lost = live && !!lastTree && !!lastTree.broken, read = live && !lost;   // the linked folder isn't there any more: nothing was read, which is not the same as an empty folder
    var old = JP.oldPrice ? JP.oldPrice.html(ctx, { pieces: pieces, live: read, lost: lost, withDev: !!withDev(ctx), judge: function (tool) { return judgeTool(ctx, tool, pieces, read); }, docOf: function (tool) { return docOf(ctx, tool); } }) : '';
    var gone = moved(ctx, live) ? '<p class="soft kit-note" data-moved>' + (ctx.row.folder_state === 'broken' ? 'The Drive folder was moved or renamed, so its files can\'t be read here.' + (ctx.slim ? ' Ask Matt to link it again.' : '')
      : 'The Drive folder can\'t be found with your Google account. It may have been moved, or not shared with you.' + (ctx.slim ? ' Ask Matt.' : '')) + '</p>' : '';
    return { html: old + gone + (pics ? '<div class="kit-pics">' + pics + '</div>' : '') + columns(Object.keys(ICON).filter(function (k) { return by[k] && !isPic(k); }).map(function (k) { return by[k]; })) + (last.length ? '<div class="kit-last">' + last.join('') + '</div>' : ''),
      made: made, all: judgeAll(ctx, pieces, live) };
  }

  /* the linked folder isn't where it was: what it holds can't be read, which is not "None yet". One made a moment ago is only on its way */
  function moved(ctx, live) {
    var r = ctx.row;
    return !!r.drive_folder && (r.folder_state === 'broken' || (live && !!lastTree && !!lastTree.broken)) && !JP.drive.justMade(ctx);
  }

  /* a development's home with no folder of its own: its pieces are the development's, so the card says that and links there (ctx.parent: { slug, label }) */
  function withDev(ctx) { return ctx.parent && !ctx.row.drive_folder ? ctx.parent : null; }

  /* the Marketing card: every row at once, from last night's scan (no files when the folder isn't linked) until Drive is read
     here, then from Drive */
  /* an agent has no Folder card: when this listing was moved to a fresh folder, the way back to the folder it had (never a
     closed listing's: fresh.own, D166) sits here */
  function earlierFiles(ctx) {
    var f = ctx.slim ? global.GVC_DRIVE_RULES.freshOf(ctx.row) : null;
    return f && f.own && DRIVE_LINK.test(f.earlierUrl || '') ? '<a class="b sm tap" data-earlier href="' + ctx.esc(asMe(f.earlierUrl)) + '" target="_blank" rel="noopener">Earlier files</a>' : '';
  }
  function countWords(n) { return n ? n + ' made' : 'Nothing made yet'; }
  function html(ctx, inner) {
    var m = JP.drive.mode(ctx), dev = withDev(ctx);
    // on a development the card folds and its header says how much there is; on a listing it is always open and its rows say it
    var head = function (n) { return '<div class="card" id="kitCard"' + (ctx.dev ? ' data-open' : ' data-collapse="off"') + '><div class="card-h"><div><h2>Marketing</h2></div>' + earlierFiles(ctx) + (ctx.dev && n !== null ? '<span class="card-n" id="kitMade">' + countWords(n) + '</span>' : '') + '</div>'; };
    var there = dev ? '<p id="kitDev">Its pieces are with <a class="link" href="?dev=' + encodeURIComponent(dev.slug) + '">' + ctx.esc(dev.label) + '</a>.</p>' : '';
    // an agent reads that one line; everyone else keeps the rows too, which say what Asana has ticked
    if (dev && ctx.slim) return head(null) + there + '</div>';
    var x = rowsHtml(m === 'none' ? {} : (ctx.row.scan && ctx.row.scan.pieces) || {}, ctx, false, inner);
    var note = dev ? '' : m === 'checking' ? 'Checking Drive…' : m === 'live' ? 'Reading the folder…' : '';
    return head(x.made) + there + '<div id="kitBody" tabindex="-1">' + x.html + '</div>' +
      (note ? '<p class="soft skel-wait" data-reading>' + note + '</p>' : '') + (m === 'scan' ? '<p class="soft kit-note"><button class="linkb" type="button" data-connect-drive>Connect Drive</button> to open these files.</p>' : '') +
      '<p class="soft kit-note" id="kitMsg" role="status">' + ctx.esc(JP.drive.msgs.kit || '') + '</p></div>';
  }

  function wire(host, ctx) {
    if (withDev(ctx) && ctx.slim) return;
    var r = ctx.row, msg = host.querySelector('#kitMsg'), body = host.querySelector('#kitBody');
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
    var openCur = function (key) {
      var cur = current[key];
      if (!cur || !cur.path) return;
      // Drive through Google knows the file's own page: open that, never a downloaded copy
      if (DRIVE_LINK.test(cur.url || '')) { global.open(asMe(cur.url), '_blank', 'noopener'); say(''); return; }
      // a blob: URL runs with this site's origin, so only types that can't run script open inline
      if (!SAFE_EXT.test(cur.name)) { elsewhere(cur); return; }
      say('Opening the file…');
      JP.drive.timed(global.GVC_DRIVE.readJobFile(r.drive_folder, cur.path, { timeoutMs: JP.drive.ms(), home: r })).then(function (f) {
        if (f.type && !SAFE_TYPE.test(f.type)) { elsewhere(cur); return; }
        var typed = f.type ? f : new global.Blob([f], { type: TYPE_OF[(/\.([a-z0-9]+)$/i.exec(cur.name) || [])[1].toLowerCase()] });
        var u = global.URL.createObjectURL(typed);
        global.open(u, '_blank', 'noopener');
        global.setTimeout(function () { global.URL.revokeObjectURL(u); }, 60000);   // the new tab has it by then
        say('');
      }, function (e) { say(e.timeout ? JP.drive.FAIL : e.message); });
    };
    var hook = function () {
      if (JP.oldPrice) JP.oldPrice.wire(body, ctx);
      wirePieces(ctx, body);
      body.querySelectorAll('[data-copy]').forEach(function (b) {
        b.addEventListener('click', function () {
          var cur = current[b.dataset.copy] || {};
          JP.drive.copyLink(r, cur.path || null, cur.url || null, msg, b).then(function () { JP.drive.msgs.kit = msg.textContent; });
        });
      });
      var dir = function () { return { drive_folder: r.drive_folder + '/' + photosDir(current.photos, ctx.slim) }; };
      var openDir = function () {
        var u = dirUrl(lastTree, photosDir(current.photos, ctx.slim));
        if (u) { global.open(asMe(u), '_blank', 'noopener'); say(''); return; }
        JP.drive.openWeb(dir(), say);
      };
      body.querySelectorAll('[data-open-dir]').forEach(function (b) { b.addEventListener('click', openDir); });
      body.querySelectorAll('[data-copy-dir]').forEach(function (b) {
        b.addEventListener('click', function () {
          JP.drive.copyLink(dir(), null, dirUrl(lastTree, photosDir(current.photos, ctx.slim)), msg, b).then(function () { JP.drive.msgs.kit = msg.textContent; });
        });
      });
      body.querySelectorAll('[data-open]').forEach(function (b) { b.addEventListener('click', function () { openCur(b.dataset.open); }); });
      restoreFocus(body);
    };
    hook();
    if (JP.drive.mode(ctx) !== 'live') return;
    JP.drive.folder(ctx).then(function (x) {
      lastTree = x.tree;
      // the sections inside the rows (photos, floorplans, posts) are other modules', already wired: they move to the new rows as they are
      var kept = {}, words = {}, says = function (k) { var v = body.querySelector('[data-kit="' + k + '"] .ln-v'); return v && !v.closest('.off') ? v.textContent : ''; };
      body.querySelectorAll('[data-slot]').forEach(function (s) { kept[s.dataset.slot] = s; words[s.dataset.slot] = ' '; });
      if (kept.posts) words.postsWord = says('posts');
      if (kept.files) words.filesWord = says('files');
      var out = rowsHtml(x.health.pieces, ctx, true, words);
      var at = global.document.activeElement, slot = at && at.closest && body.contains(at) ? at.closest('[data-slot]') : null;
      remember();   // focus goes back to the same row, or to the same button: of the old-price line, a piece's Make, or the showsheet's confirm
      var onBtn = at && at.closest && at.closest('#oldPrice, #makeSheet, #kitBody [data-build]') ? JP.held.of(at) : null;
      if (onBtn) pending = null;
      body.innerHTML = out.html;
      body.querySelectorAll('[data-slot]').forEach(function (s) { if (kept[s.dataset.slot]) s.replaceWith(kept[s.dataset.slot]); });
      if (JP.videoLine) JP.videoLine.drawn();   // Drive may know a newer video than last night's scan did
      if (slot && at.isConnected && at.getClientRects().length) at.focus({ preventScroll: true });   // moving it took the focus off it
      else if (slot) pending = { root: 'kitBody', key: slot.dataset.slot };
      var madeN = host.querySelector('#kitMade');
      if (madeN) madeN.textContent = countWords(out.made);
      var reading = host.querySelector('.card > [data-reading]');
      if (reading) reading.remove();
      if (onBtn) JP.held.back(onBtn);
      if (ctx.onSheet && body.isConnected) ctx.onSheet(out.all);   // a read that lands after a redraw paints nothing
      hook();
    }, function (e) {
      if (JP.oldPrice && body.isConnected) JP.oldPrice.failed(body, ctx);
      var reading = host.querySelector('.card > [data-reading]');
      if (reading) { reading.className = 'fmsg'; reading.setAttribute('role', 'alert'); reading.textContent = e.timeout ? JP.drive.FAIL : e.message; }
    });
  }

  /* would the sheet have a photo on its front: the same picks the desktop app makes (sheet-job.js photosOf) */
  function hasFront(ctx, pieces) {
    var R = global.GVC_DRIVE_RULES, p = global.GVC_SHEETJOB.photosOf(ctx.row, ((pieces || {}).photos || []).filter(function (f) { return !f.archived && f.path && R.of(ctx.row).allowedInJob(f.path) && !R.isJunk(f.name) && IMG.test(f.name); }).map(function (f) { return f.path; }));
    return !!(p && p.front);
  }
  /* a piece's name in plain words, for the header's Update button */
  function nameOf(tool) { return tool === 'showsheet' ? 'showsheet' : NAME[tool] || tool; }
  /* after a step was ticked on the page (step-ask.js): the Marketing checklist's row, and of each other row what Asana's step changes: its lines, its mark,
     and whether it opens. Drawn in a page of its own, so no picture is asked for again, and from the files the card shows now, which its buttons go on opening */
  function recount(ctx) {
    var host = global.document.getElementById('kitHost'), was = host && host.querySelector('[data-kit="checklist"]');
    if (!was || !drawn || drawn.id !== ctx.row.id) return;
    var slots = {}; host.querySelectorAll('[data-slot]').forEach(function (s) { slots[s.dataset.slot] = ' '; });   // a row's own section decides too whether it opens
    var files = current, page = new global.DOMParser().parseFromString(rowsHtml(drawn.pieces, ctx, drawn.live, slots).html, 'text/html'), now = page.querySelector('[data-kit="checklist"]');
    current = files;
    if (!now) return;
    page.querySelectorAll('[data-kit]').forEach(function (k) {
      var at = host.querySelector('[data-kit="' + k.dataset.kit + '"]'), head = at && at.querySelector('.kt-row'), box = at && at.querySelector('.kt-in'), head2 = k.querySelector('.kt-row'), box2 = k.querySelector('.kt-in');
      if (!head || !box || k === now || k.dataset.kit === 'posts' || k.dataset.kit === 'files') return;
      var lines = box.querySelector('.kt-body:not(.vl)'), lines2 = box2.querySelector('.kt-body:not(.vl)');   // .vl: the shoot and video line, video-line.js's own
      if (!lines && lines2) box.insertBefore(lines2, box.firstChild);
      else if (lines && !lines2) lines.remove();
      else if (lines) {
        lines.querySelectorAll('[data-step],.kmm').forEach(function (d) { d.remove(); });
        lines2.querySelectorAll('[data-step],.kmm').forEach(function (d) { lines.appendChild(d); });   // they are its last lines (asanaLines)
      }
      at.classList.toggle('stale', k.classList.contains('stale'));
      if (head.tagName !== head2.tagName) { head.replaceWith(head2); box.id = box2.id; box.hidden = box2.hidden; }   // a grey row with a tick to read opens; without it, it is grey again
    });
    was.querySelector('#kitCount').textContent = now.querySelector('#kitCount').textContent;
    was.querySelector('.ck-block').innerHTML = now.querySelector('.ck-block').innerHTML;
  }

  JP.kit = { recount: recount, nameOf: nameOf, hasFront: hasFront, row: row, columns: columns, html: html, wire: wire, judge: judge, judgeAll: judgeAll, piecesHtml: piecesHtml, wirePieces: wirePieces, remember: remember, HELPER_MAKES: HELPER_MAKES, openRequest: openRequest, askedHtml: askedHtml, soldYet: soldYet };
})(window);
