/* ============================================================
   JOB PAGE: the Drive folder card (spec §2.6, S15, S16, S21, S22), and the
   Drive helpers every Drive card shares (GVC_JP.drive).

     GVC_JP.drive.mode(ctx)   'live' (Drive connected here, folder linked) ·
                              'scan' (no Drive here: last night's scan) ·
                              'checking' (Drive state not known yet) · 'none' (no folder)
     GVC_JP.drive.timed(p)    p, or "Drive hasn't downloaded this yet." after
                              window.GVC_JP_TIMEOUT_MS (default 20 s)
     GVC_JP.drive.folder(ctx) → Promise<{ tree, health }> read once per page per
                              folder (GVC_DRIVE.tree, cut down by
                              GVC_DRIVE_RULES.jobTree, then GVC_HEALTH.health)
     GVC_JP.drive.link(row, file, stored) → Promise<Drive link | null>: the
                              helper's POST /drive-link, else the stored link
     GVC_JP.drive.gPath(row, file)  the G: path of the folder or a file in it
     GVC_JP.drive.copy(text, ok, el, btn) copies, saying so in el and on the button
     GVC_JP.folder.html(ctx) / wire(host, ctx)   the card
     GVC_JP.folder.freshNext(ctx)                will it offer Start a fresh folder once this listing is back in Prep

   Make its folder (stage 9, owner, admins and ops only): a deal with no folder linked shows the path the rule wants and
   asks Matt's desktop to make it (GVC_FOLDER_ASK, the folder_requests table), then follows the request every 3 s:
   waiting, making, made (the page reloads and the card shows the folder), or not made (with why, and a new try).
   A Pitch-stage deal always asks Sale or Rental first (its kind is only the default); any other deal uses its kind.
   Developments and their houses never get it (decision 21).

   Start a fresh folder (R7, D166; owner, admins and ops): a listing in Prep gets a clean year folder ("5A/2026 listing") inside the
   one it has, after a sentence that says so and a second press. Not drawn once it is on this year's, unless an older listing
   is on the same folder; a folder the standard would not keep it in says so instead. With no folder linked, it is offered
   only where a request stopped at the home's old folder (result.existing), and then in place of Make its folder. While a listing is on a year folder the
   card shows Earlier files and the place's past listings.
   Under the owner's View as both are drawn and neither can be sent: the buttons are greyed and say Preview only.

   Add files, and the line that says where the last ones asked for stand, are add-files.js.

   The folders and the files in them are files.js: readable folders only, shut to begin with. Loose top files are a count;
   paperwork is one greyed "Paperwork, open it in Drive" line, or for Matt and the listing's ops manager (GVC_SEES mayOpenPaperwork) a
   link to each of those folders on Drive, labelled by its kind. No paperwork name is ever shown. A file's name is never on a button
   (Matt, 11-03): it is plain text, inside a folder someone opened.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var FAIL = 'Drive hasn\'t downloaded this yet.';
  var cache = {};   // drive_folder → Promise<{ tree, health }>
  var msgs = {};    // card id → last message, kept across a redraw

  function ms() { var n = +global.GVC_JP_TIMEOUT_MS; return n > 0 ? n : 20000; }
  function timed(p) {
    var timer;
    var limit = new Promise(function (_, rej) {
      timer = setTimeout(function () { var e = new Error(FAIL); e.timeout = true; rej(e); }, ms());
    });
    return Promise.race([Promise.resolve(p), limit]).then(function (v) { clearTimeout(timer); return v; },
      function (e) { clearTimeout(timer); throw e; });
  }
  function mode(ctx) {
    var r = ctx.row;
    if (!r.drive_folder || r.folder_state !== 'linked') return 'none';
    if (ctx.drive === 'connected' && global.GVC_DRIVE && global.GVC_DRIVE.tree) return 'live';
    if (ctx.drive == null) return 'checking';
    return 'scan';
  }
  function day(v) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v));   // a plain date is that day wherever the page is
    var now = new Date().getFullYear();   // the year only when it isn't this one
    if (m) return global.GVC_WORDS.date(m[0], { year: +m[1] !== now });
    var t = typeof v === 'number' ? v : Date.parse(v);
    if (isNaN(t)) return '';
    var d = new Date(t);
    return global.GVC_WORDS.date(d, { year: d.getFullYear() !== now });
  }
  function folder(ctx) {
    var r = ctx.row, key = r.drive_folder;
    var papers = ctx.kind === 'listing' && !!ctx.see && ctx.see.mayOpenPaperwork(r);   // where the paperwork is, for the people who get the links alone: nobody else's page holds it
    if (!cache[key]) {
      cache[key] = timed(global.GVC_DRIVE.tree(key, { depth: 4, timeoutMs: ms(), home: r, papers: papers })).then(function (raw) {
        if (!papers && raw) delete raw.papers;
        var tree = global.GVC_DRIVE_RULES.of(r).jobTree(raw);   // again here: whatever GVC_DRIVE returns, only the allowed shape is used
        var root = String(key).split('/')[0];
        return { tree: tree, health: global.GVC_HEALTH.health(tree, { market: r.market, driveRoot: root, isNew: false, home: r, together: global.GVC_HEALTH.togetherOf(ctx.docs) }) };
      });
      cache[key].catch(function () { /* each card shows the failure itself */ });
    }
    return cache[key];
  }
  /* read it again, keeping what is here if that fails: for pictures whose links ran out, never a reason to lose a card that was drawn */
  function again(ctx) {
    var key = ctx.row.drive_folder, had = cache[key];
    delete cache[key];
    var now = folder(ctx);
    now.catch(function () { if (cache[key] === now && had) cache[key] = had; });
    return now;
  }
  function forget(ctx) { delete cache[ctx.row.drive_folder]; }

  var DRIVE_URL = /^https:\/\/drive\.google\.com\//;
  function link(row, file, stored) {
    stored = stored && DRIVE_URL.test(stored) ? stored : null;
    if (!file && !stored && row.scan && DRIVE_URL.test(row.scan.folderUrl || '')) stored = row.scan.folderUrl;
    var body = { folder: row.drive_folder };
    if (file) body.file = file;
    return global.GVC_SHELL.helper('POST', '/drive-link', body).then(function (x) {
      return x && DRIVE_URL.test(x.url || '') ? x.url : stored;
    }, function () { return stored; });
  }
  function gPath(row, file) {
    return 'G:\\Shared drives\\' + String(row.drive_folder).split('/').join('\\') + (file ? '\\' + String(file).split('/').join('\\') : '');
  }
  /* the copy starts inside the tap, with the text still to come: an iPhone refuses one that begins after a wait */
  function put(text) {
    var c = global.navigator.clipboard, plain = function () { return text.then(function (t) { return c.writeText(t); }); };
    if (!c) return text.then(function () { throw new Error('no clipboard'); });
    if (!global.ClipboardItem || !c.write) return plain();
    try {
      return c.write([new global.ClipboardItem({ 'text/plain': text.then(function (t) { return new global.Blob([t], { type: 'text/plain' }); }) })]).catch(plain);
    } catch (e) { return plain(); }
  }
  /* the button itself says it worked: the line that says so can be off the screen */
  function flash(btn) {
    var word = btn && btn.lastChild;
    if (!word || word.nodeType !== 3 || btn.hasAttribute('data-copied')) return;
    var was = word.nodeValue;
    btn.setAttribute('data-copied', ''); word.nodeValue = 'Copied';
    global.setTimeout(function () { word.nodeValue = was; btn.removeAttribute('data-copied'); }, 2500);
  }
  /* put el on the screen, and keep it there while the page is still growing around it (cards that load late), for two seconds or until the person moves */
  function intoView(el) {
    if (!el.scrollIntoView) return;
    var go = function () { el.scrollIntoView({ block: 'nearest', behavior: 'instant' }); }, doc = global.document, moves = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
    go();
    if (!global.ResizeObserver) return;
    var ro = new global.ResizeObserver(go), stop = function () { ro.disconnect(); moves.forEach(function (m) { doc.removeEventListener(m, stop, true); }); };
    ro.observe(doc.body); global.setTimeout(stop, 2000);
    moves.forEach(function (m) { doc.addEventListener(m, stop, true); });
  }
  /* text: a string or a promise of one; ok: the words that say it worked, or a function that gives them; btn: the button pressed */
  function copy(text, ok, el, btn) {
    var p = Promise.resolve(text), doc = global.document;
    return put(p).then(function () { if (el) el.textContent = typeof ok === 'function' ? ok() : ok; flash(btn); },
      function () {
        return p.then(function (t) {
          if (!el) return;
          el.textContent = 'This browser didn\'t copy it. Select it and copy it, or press and hold it on a phone: ';
          if (!DRIVE_URL.test(t)) el.appendChild(doc.createTextNode(t));
          else { var a = doc.createElement('a'); a.className = 'link'; a.href = t; a.target = '_blank'; a.rel = 'noopener'; a.textContent = t; a.style.overflowWrap = 'anywhere'; el.appendChild(a); }
          intoView(el);   // the line can be far below the button, off a phone's screen
        });
      });
  }
  /* copy a Drive link: the helper's, else the stored one, else the G: path */
  function copyLink(row, file, stored, el, btn) {
    if (el) el.textContent = 'Finding the Drive link…';
    var known = false;
    return copy(link(row, file, stored).then(function (u) { known = !!u; return u || gPath(row, file); }),
      function () { return known ? 'Copied the Drive link.' : 'No Drive link known yet, so the folder path was copied instead.'; }, el, btn);
  }
  /* open a folder on drive.google.com in a new tab (Matt, 10-30); File Explorer only when no Drive link is known.
     The tab opens at the click, before the link is found, so the browser doesn't block it as a pop-up. */
  function openWeb(row, say) {
    var tab = global.open('about:blank', '_blank');
    say('Finding the folder on Drive…');
    return link(row, null, null).then(function (u) {
      if (u && tab) { tab.location.href = global.GVC_PROPS && global.GVC_PROPS.asMe ? global.GVC_PROPS.asMe(u) : u; say('Opened the folder on Google Drive.'); return; }
      if (tab) tab.close();
      return global.GVC_SHELL.helper('POST', '/open-folder', { folder: row.drive_folder }).then(function (x) {
        say(x.ok ? 'No Drive link known for it yet, so it opened in File Explorer.' : (x.error || 'Couldn\'t open it.'));
      });
    }).catch(function (e) { if (tab) tab.close(); say(e.message); });
  }
  JP.drive = { FAIL: FAIL, ms: ms, timed: timed, mode: mode, folder: folder, forget: forget, link: link, gPath: gPath,
    copy: copy, copyLink: copyLink, openWeb: openWeb, day: day, again: again, msgs: msgs, justMade: justMade };

  /* ---------- the card ---------- */
  function mismatchLines(ctx) {
    var esc = ctx.esc;
    return ((ctx.job && ctx.job.match) || []).filter(function (m) { return m.code === 'M6' || m.code === 'M7'; }).map(function (m) {
      return '<div class="hl warn"><span class="x">' + ctx.I('alert') + '<span><span class="code" title="' + esc(m.code) + '">' + esc((window.GVC_WORDS ? GVC_WORDS.check(m.code) : m.code)) + '</span> ' + esc(m.text) + '</span></span>' +
        (m.key === 'M7:drive' ? '<button class="b sm" type="button" data-copy-folder>' + ctx.I('copy') + 'Copy</button>' : '') + '</div>';
    }).join('');
  }
  /* a note's folders as people say them: "Photos, Finals holds two", with no slashes (last night's saved notes too) */
  function plainNote(s) { return String(s || '').replace(/Archive\\\./g, 'the Archive folder.').replace(/\\(?=\s)/g, '').replace(/\\/g, ', '); }
  function notesHtml(notes, ctx) {
    return (notes || []).map(function (n) {
      return '<div class="hl warn" data-note="' + ctx.esc(n.code) + '"><span class="x">' + ctx.I('alert') + '<span>' + ctx.esc(plainNote(n.text)) + '</span></span></div>';
    }).join('');
  }

  /* a link to each paperwork folder, by its kind: "Docs", "Docs 2", "2026 Sale: Offers". Opening is all there is, and as the person's own Google account */
  function papersHtml(papers, ctx) {
    var esc = ctx.esc, P = global.GVC_PROPS, n = {};
    if (!papers.length) return '';
    return '<div class="hl" data-papers><span class="x">' + ctx.I('file') + 'Paperwork</span><span class="k papers">' + papers.map(function (p) {
      var label = (p.in ? p.in + ': ' : '') + p.kind; n[label] = (n[label] || 0) + 1;
      return '<a class="link" href="' + esc(P && P.asMe ? P.asMe(p.url) : p.url) + '" target="_blank" rel="noopener" aria-label="Open paperwork in Drive: ' + esc(label + (n[label] > 1 ? ' ' + n[label] : '')) + '">' + esc(label + (n[label] > 1 ? ' ' + n[label] : '')) + '</a>';
    }).join('') + '</span></div>';
  }

  /* files were sorted by Add files a moment ago and Drive still lists one that went to Archive: that piece's "2 current files" isn't so, and the
     folder is read once more. Archive can add "(2)" to a name */
  function catchingUp(x, ctx) {
    var m = (ctx.marks || [])[0], at = m && m.status === 'done' ? Date.parse(m.done_at) : NaN, went = (m && m.result && m.result.moved) || [];
    if (isNaN(at) || Date.now() - at > 2 * 60e3 || !x.health.pieces) return null;
    went = went.concat(went.map(function (n) { return String(n).replace(/ \(\d+\)(?=\.[^.]*$|$)/, ''); }));
    var piece = String(m.tool).replace(/-.*/, ''), doc = (ctx.docs || []).filter(function (d) { return d.tool === m.tool && d.output && d.output.via === 'added'; })[0], now = ((doc && doc.output.files) || []).map(function (f) { return f && f.name; }), here = (x.health.pieces[piece] || []).filter(function (f) { return !f.archived && went.indexOf(f.name) >= 0; });
    // the new one can have the very name of the one it replaced: on its own it is no sign of a wait
    return here.length > here.filter(function (f, i) { return now.indexOf(f.name) >= 0 && here.map(function (h) { return h.name; }).indexOf(f.name) === i; }).length ? { id: m.id, says: ' current ' + piece + ' files ' } : null;
  }
  var lookedAgain = {};   // a sort's id → the folder was read once more after it
  function liveBody(x, ctx) {
    var t = x.tree, h = x.health, late = catchingUp(x, ctx);
    // a folder made a moment ago isn't on this computer's Drive yet: it is not missing, and must not be linked again
    if (t.broken && justMade(ctx)) return notesHtml([{ code: 'settling', text: 'Drive hasn\'t brought the new folder to this computer yet. Reload the page in a minute.' }], ctx);
    var out = notesHtml(late ? h.notes.filter(function (n) { return n.code !== 'twoCurrent' || n.text.indexOf(late.says) < 0; }) : h.notes, ctx);
    if (t.broken) return out;
    out += JP.files.html(t, ctx);
    var doc = (t.children || []).filter(function (c) { return c.kind === 'file' && global.GVC_DRIVE_RULES.of(ctx.row).allowedInJob(c.name); });
    if (doc.length) out += '<div class="hl"><span class="x">' + ctx.I('file') + 'Details doc</span><span class="k">' + doc.length + ' found</span></div>';
    var loose = h.counts.looseTop;
    if (loose) out += '<div class="hl"><span class="x">Files outside the folders</span><span class="k">' + loose + ', open in Drive</span></div>';
    var skipped = (t.children || []).filter(function (c) { return c.skipped; });
    var docs = skipped.filter(function (c) { return c.name === 'Docs'; }).length, other = skipped.length - docs;
    var links = ctx.kind === 'listing' && ctx.see && ctx.see.mayOpenPaperwork(ctx.row) ? papersHtml(t.papers || [], ctx) : '';
    if (links) out += links;
    else if (docs + other) out += '<div class="troff">Paperwork' + (docs + other > 1 ? ' (' + (docs + other) + ' folders)' : '') + ', open it in Drive</div>';
    if (t.otherCount) out += '<div class="troff">' + t.otherCount + ' other folder' + (t.otherCount === 1 ? '' : 's') + ', open in Drive</div>';
    return out;
  }
  function scanBody(ctx) {
    var r = ctx.row, s = r.scan || {}, h = s.health || {}, c = h.counts || {}, ph = c.photos || {}, out = '';
    out += notesHtml(h.notes, ctx);
    if (s.scannedAt) {
      out += '<div class="hl"><span class="x">' + ctx.I('photo') + 'Photos</span><span class="k">' + (ph.usable != null ? +ph.usable || 0 : +ph.edited || 0) + ' finished' + (ph.raw ? ' · ' + ph.raw + ' raw' : '') + '</span></div>';
      if (s.detailsDoc) out += '<div class="hl"><span class="x">' + ctx.I('file') + 'Details doc</span><span class="k">found</span></div>';
      if (c.looseTop) out += '<div class="hl"><span class="x">Files outside the folders</span><span class="k">' + c.looseTop + ', open in Drive</span></div>';
    }
    return out;
  }

  /* ---------- Make its folder ---------- */
  var mk = { pid: null, seed: null, req: null, type: null, town: '', busy: false, msg: '', note: '', sure: false, older: null, there: null, timer: null };

  function dealTown(row) {
    var f = (row.asana && row.asana.fields) || {};
    return String(f['📍 City/Hood'] || (row.core && row.core.city) || '').replace(/\s+/g, ' ').trim();
  }
  /* may this card offer it: a sale or rental deal of its own (never a development or one of its houses), no folder linked */
  function canMake(ctx) {
    var r = ctx.row;
    return !!(ctx.canFolder && ctx.kind === 'listing' && !ctx.dev && !r.dev_project_id && r.market && mode(ctx) === 'none');
  }
  function seed(ctx) {
    var r = ctx.row;
    if (mk.pid !== r.id) { mk = { pid: r.id, seed: null, req: null, type: null, town: dealTown(r), busy: false, msg: '', note: '', sure: false, older: null, there: null, timer: mk.timer }; }
    if (mk.seed !== ctx.folderReq) { mk.seed = ctx.folderReq; mk.req = ctx.folderReq || null; }
    if (!mk.type) mk.type = r.kind === 'rental' ? 'rental' : 'resale';
  }
  // a finished request's notes stay on the card for three days, then the folder just stands as it is
  function recent(req) { var t = Date.parse(req.finished_at); return isNaN(t) || Date.now() - t < 3 * 864e5; }
  function justMade(ctx) {
    var q = ctx.folderReq, t = q && q.status === 'done' ? Date.parse(q.finished_at) : NaN;
    return !isNaN(t) && Date.now() - t < 10 * 60e3;
  }
  /* has Matt's computer been heard from? The desktop app says so each time it writes one of its switch rows, whichever they say. null until it is
     read, or when it can't be: then nothing is shut, and a request waits its turn as it always has */
  var quiet = null;
  function listen(done) {
    var FR = global.GVC_FOLDER_REQUEST;
    global.GVC_PROPS.call('/rest/v1/sync_state?kind=in.(' + FR.START_KIND + ',' + FR.PITCH_KIND + ')&select=checked_at').then(function (rows) {
      var at = (rows || []).map(function (x) { return Date.parse(x.checked_at); }).filter(isFinite), was = away();
      quiet = at.length ? Date.now() - Math.max.apply(null, at) >= FR.START_FRESH_MS : null;
      if (away() !== was) done();
    }, function () { var was = away(); quiet = null; if (was) done(); });   // not known: nothing is shut
  }
  function away() { return quiet === true; }
  function awayLine() { return '<p class="sa-line sa-quiet" id="fmkAway">Matt\'s computer hasn\'t checked in, so a folder can\'t be made right now. Reload this page in a few minutes.</p>'; }
  function preview(ctx) { return !!(ctx.me && ctx.me.preview); }
  function pre(ctx) { return preview(ctx) ? ' <span class="sa-pre">Preview only</span>' : ''; }
  function pitchStage(r) { return r.stage === 'Pitch'; }
  function wanted(ctx) {
    var r = ctx.row, c = r.core || {};
    // the name is the rule's, made from the deal's address and unit (the desktop reads the Asana label, which the same rule writes)
    return global.GVC_FOLDER_PREVIEW.of(c.address ? { market: r.market, type: mk.type, address: c.address, unit: c.unit, town: mk.town, folders: mk.there || [] }
      : { market: r.market, type: mk.type, name: r.label, address: r.label, town: mk.town });
  }
  /* the fresh folder this card may offer: { confirm }, { stop } or null. older: is an earlier listing on this same folder */
  function onYears(r) { return global.GVC_FOLDER_REQUEST.onThisYears(r, global.GVC_FOLDER_REQUEST.nyYear()); }
  function freshOffer(ctx) {
    var r = ctx.row, req = mk.req, none = mode(ctx) === 'none';
    if (!ctx.canFolder || ctx.kind !== 'listing' || ctx.dev || (!none && onYears(r) && !mk.older)) return null;
    return global.GVC_FOLDER_ASK.fresh(r, none && req && req.status === 'failed' ? global.GVC_FOLDER_ASK.result(req).existing : null);
  }
  /* will this card offer it once the listing is back in Prep (the stage sheet's line, R11b): the same test, with the stage read as Prep */
  function freshNext(ctx) {
    if (ctx.slim || !ctx.row || mk.pid !== ctx.row.id || global.GVC_FOLDER_ASK.open(mk.req)) return false;
    var f = freshOffer(Object.assign({}, ctx, { row: Object.assign({}, ctx.row, { stage: 'Prep' }) }));
    return !!(f && f.confirm);
  }
  function freshHtml(ctx, f) {
    var none = mode(ctx) === 'none', esc = ctx.esc, off = mk.busy ? ' disabled' : '', stop = off || away() || preview(ctx) ? ' disabled' : '';
    if (!f) return '';
    if (f.stop) return '<p class="fmk-note" data-fresh-stop>' + esc(f.stop) + '</p>';
    if (!mk.sure) return '<div><button class="b' + (none ? ' primary' : '') + '" type="button" id="fmkFresh"' + (away() ? ' disabled aria-describedby="fmkAway"' : '') + '>' + ctx.I('folder') + (none ? 'Start a fresh folder inside it' : 'Start a fresh folder') + '</button>' + (away() ? awayLine() : '') + '</div>';
    // on an earlier year's folder "inside this one" means the home's folder, so it is named
    var flat = function (x) { return String(x || '').replace(/\\/g, '/').replace(/\/+$/, ''); };
    var home = f.folder && flat(f.folder) !== flat(ctx.row.drive_folder) ? '<p class="fmk-path">' + esc(f.folder) + '</p>' : '';
    return '<div class="fmk-form"><div class="fmk-form" id="fmkSure" tabindex="-1">' + home + f.confirm.map(function (x) { return '<p class="fmk-state">' + esc(x) + '</p>'; }).join('') + '</div><div class="fbtn"><button class="b primary" type="button" id="fmkYes"' + stop + '>Make the fresh folder</button>' +
      '<button class="b" type="button" id="fmkNo"' + off + '>Cancel</button>' + pre(ctx) + '</div></div>';
  }
  function nearOf(req) { return (req && req.status === 'failed' && global.GVC_FOLDER_ASK.result(req).near) || []; }
  function makeHtml(ctx) {
    var esc = ctx.esc, r = ctx.row, ask = global.GVC_FOLDER_ASK, req = mk.req, out = '';
    var live = ask.open(req), offer = live ? null : freshOffer(ctx), sure = mk.sure && offer && offer.confirm;
    // while the fresh folder's question is on the card, the request before it says nothing
    if (req && !sure && (live || req.status === 'failed' || (req.status === 'done' && recent(req)))) {
      var said = ask.freshState(req, !!earlierUrl(ctx)) || [ask.stateWord(req)];
      out += '<p class="fmk-state' + (req.status === 'failed' ? ' bad' : '') + '" data-fstate="' + esc(req.status) + '" role="status" tabindex="-1"><b>' + esc(said[0]) + '</b>' + (said[1] ? ' ' + esc(said[1]) : '') + '</p>';
      ask.notes(req).forEach(function (n) { out += '<p class="fmk-note" data-fnote>' + esc(n) + '</p>'; });
      // the desktop app stopped at a folder that may be another home's (near-home.js): the person who knows says so, and it is asked for again
      if (nearOf(req).length && ctx.canFolder) out += '<div><button class="b" type="button" id="fmkOther"' + (mk.busy || away() || preview(ctx) ? ' disabled' : '') + '>It\'s a different home, make the folder</button>' + pre(ctx) + '</div>';
    }
    if (canMake(ctx) && !live && !(offer && offer.confirm) && !(req && req.status === 'done' && recent(req))) {
      var w = wanted(ctx);
      out += '<div class="fmk-form">';
      if (pitchStage(r)) {
        out += '<div class="fmk-ask"><span class="lbl" id="fmkTypeL">This pitch is a</span><div class="seg" role="group" aria-labelledby="fmkTypeL" id="fmkType">' +
          '<button type="button" data-ftype="resale" aria-pressed="' + (mk.type === 'resale') + '">Sale</button>' +
          '<button type="button" data-ftype="rental" aria-pressed="' + (mk.type === 'rental') + '">Rental</button></div></div>';
      }
      if (global.GVC_FOLDER_PREVIEW.townRequired(r.market, mk.type)) {
        out += '<label class="fmk-ask"><span class="lbl">Town</span><input class="inp" id="fmkTown" maxlength="80" autocomplete="off" value="' + esc(mk.town) + '"></label>';
      }
      out += '<p class="fmk-path" id="fmkPath">' + esc(w.path ? w.text : w.why) + '</p>' +
        '<div><button class="b primary" type="button" id="fmkGo"' + (w.path && !mk.busy && !away() && !preview(ctx) ? '' : ' disabled') + (away() ? ' aria-describedby="fmkAway"' : '') + '>' + ctx.I('folder') + 'Make its folder</button>' + pre(ctx) + (away() ? awayLine() : '') + '</div>';
      out += '</div>';
    }
    out += freshHtml(ctx, offer);
    if (mk.note) out += '<p class="fnote" role="status">' + esc(mk.note) + '</p>';
    if (mk.msg) out += '<p class="fmsg" role="alert" tabindex="-1">' + esc(mk.msg) + '</p>';
    return out;
  }
  function paintMake(host, ctx) {
    var box = host.querySelector('#folderMake');
    if (box) box.innerHTML = makeHtml(ctx);
  }
  function poll(host, ctx) {
    var ask = global.GVC_FOLDER_ASK;
    if (!ask.open(mk.req)) return;
    if (mk.timer && mk.host === host) return;
    if (mk.timer) clearInterval(mk.timer);   // a redraw gave the card a new host
    var pid = mk.pid;
    mk.host = host;
    mk.timer = setInterval(function () {
      if (mk.pid !== pid || !host.isConnected) { clearInterval(mk.timer); mk.timer = null; return; }
      ask.find({ propertyId: pid }).then(function (q) {
        if (!q || mk.pid !== pid) return;
        var was = mk.req && mk.req.status, box = host.querySelector('#folderMake'), had = !!box && box.contains(document.activeElement);
        // a redraw takes the focused line away: whoever was on it stays on what it says now
        var keep = function () { var to = had && document.querySelector('#folderMake [data-fstate]'); if (to) to.focus(); };
        mk.req = q;
        if (ask.open(q)) { if (was !== q.status) { paintMake(host, ctx); keep(); } return; }
        clearInterval(mk.timer); mk.timer = null;
        if (q.status === 'done' && JP.reload) Promise.resolve(JP.reload()).then(keep);   // the deal now has its folder: the page reads it again
        else { paintMake(host, ctx); keep(); }
      });
    }, global.__jobPollMs || 3000);
  }
  function wireMake(host, ctx) {
    var box = host.querySelector('#folderMake');
    if (!box) return;
    var ask = global.GVC_FOLDER_ASK;
    // the button that was pressed is gone: a keyboard or a screen reader goes on from what was said
    var land = function () { var to = box.querySelector(mk.msg ? '.fmsg' : '[data-fstate]'); if (to) to.focus(); };
    var send = function (o) {
      if (preview(ctx) || away()) return;   // View as: never a real request; a computer that is off: nothing that would happen days later
      mk.busy = true; mk.msg = ''; mk.note = ''; paintMake(host, ctx);
      ask.send(o).then(function (x) {
        mk.busy = false; mk.sure = false; mk.req = x.req;
        if (x.joined) mk.note = 'This folder was already asked for. Here is where it stands.';
        paintMake(host, ctx); land(); poll(host, ctx);
      }, function (er) {
        mk.busy = false; mk.msg = er.message || 'The request didn\'t go through.'; paintMake(host, ctx); land();
      });
    };
    box.addEventListener('click', function (e) {
      var fresh = e.target.closest('#fmkFresh, #fmkNo');
      if (fresh) { mk.sure = fresh.id === 'fmkFresh'; mk.msg = ''; paintMake(host, ctx); var to = box.querySelector(mk.sure ? '#fmkSure' : '#fmkFresh'); if (to) to.focus(); return; }
      if (e.target.closest('#fmkYes') && !mk.busy) {
        var q = ctx.row, qc = q.core || {};
        send({ market: q.market, type: q.kind === 'rental' ? 'rental' : 'resale', address: qc.address || q.label, unit: qc.unit, town: dealTown(q), propertyId: q.id, fresh: true });
        return;
      }
      if (e.target.closest('#fmkOther') && !mk.busy) {
        var was = mk.req;
        send({ market: was.market, type: was.type, address: was.address, unit: was.unit, town: was.town, propertyId: was.property_id, fresh: was.fresh_folder === true,
          differentFrom: (was.different_from || []).concat(nearOf(was).map(function (x) { return x.key; })) });
        return;
      }
      var t = e.target.closest('[data-ftype]');
      if (t) { mk.type = t.dataset.ftype; mk.msg = ''; mk.note = ''; paintMake(host, ctx); var again = box.querySelector('[data-ftype="' + mk.type + '"]'); if (again) again.focus(); return; }
      var go = e.target.closest('#fmkGo');
      if (!go || go.disabled || mk.busy) return;
      var r = ctx.row, c = r.core || {}, w = wanted(ctx);
      if (!w.path) return;
      send({ market: r.market, type: mk.type, address: c.address || r.label, unit: c.unit, town: mk.town, propertyId: r.id });
    });
    box.addEventListener('input', function (e) {
      if (e.target.id !== 'fmkTown') return;
      mk.town = e.target.value;
      var w = wanted(ctx), p = box.querySelector('#fmkPath'), g = box.querySelector('#fmkGo');
      if (p) p.textContent = w.path ? w.text : w.why;
      if (g) g.disabled = !w.path || mk.busy || away() || preview(ctx);
    });
    if (box.querySelector('button')) listen(function () { if (host.isConnected && !mk.busy) paintMake(host, ctx); });
    poll(host, ctx);
    // the folders of the listings at this street number, so the path shown is in the building's own folder ("565 WEA"), where the desktop will make it
    var at = ctx.row, num = /^\d+/.exec(String((at.core || {}).address || '').trim()), m = global.GVC_MARKETS.get(at.market);
    if (mk.there === null && num && m && m.buildingFolders && canMake(ctx)) {
      mk.there = [];
      global.GVC_PROPS.call('/rest/v1/properties?select=id,drive_folder&market=eq.' + encodeURIComponent(at.market) + '&folder_state=eq.linked&core->>address=ilike.' + num[0] + encodeURIComponent(' ') + '*&order=created_at.desc&limit=50').then(function (list) {
        if (mk.pid !== at.id) return;
        mk.there = (list || []).map(function (x) { return x.drive_folder; }).filter(Boolean);
        var p = host.querySelector('#fmkPath'), w = p && wanted(ctx);
        if (p) p.textContent = w.path ? w.text : w.why;
      }, function () { /* the page then shows only the rule's path */ });
    }
    // on this year's folder already: only an older listing linked to the same one (by hand) lets this one have the next
    var row = ctx.row;
    if (mk.older === null && row.stage === 'Prep' && mode(ctx) !== 'none' && onYears(row)) {
      mk.older = false;
      global.GVC_PROPS.call('/rest/v1/properties?drive_folder=eq.' + encodeURIComponent(row.drive_folder) + '&folder_state=eq.linked&select=id,created_at&limit=20').then(function (list) {
        if (mk.pid !== row.id || !(list || []).some(function (x) { return x.id !== row.id && x.created_at < row.created_at; })) return;
        mk.older = true;
        if (host.isConnected) paintMake(host, ctx);
      }, function () { /* no answer: nothing is offered */ });
    }
  }

  /* while the listing is on a year folder of its own: the folder before it, and the place's past listings */
  function earlierUrl(ctx) {
    var f = global.GVC_DRIVE_RULES.freshOf(ctx.row);
    return f && DRIVE_URL.test(f.earlierUrl || '') ? f.earlierUrl : '';
  }
  function earlierHtml(ctx) {
    var url = earlierUrl(ctx), esc = ctx.esc;
    if (!global.GVC_DRIVE_RULES.freshOf(ctx.row)) return '';
    var past = JP.deals.rows(ctx.deals, ctx.row.id).past.filter(function (d) { return d.type === 'Sale' || d.type === 'Rental'; }).map(function (d) {
      return '<a class="tap" href="../job/?listing=' + encodeURIComponent(d.slug) + '">' + esc(d.word + ' ' + d.year) + '</a>'; }).join(', ');
    return (url ? '<div class="fbtn"><a class="b sm tap" data-earlier href="' + esc(global.GVC_PROPS.asMe ? global.GVC_PROPS.asMe(url) : url) + '" target="_blank" rel="noopener">Earlier files</a></div>' : '') +
      (past ? '<p class="fnote" data-earlier-here>Earlier here: ' + past + '</p>' : '');
  }

  /* where the folder is, in words: "200 Fresh St, 3C" (its last two folders, and one more for a home's own year folder: "200 Fresh St, 3C, 2026 listing") */
  function nameOf(r) {
    var s = String(r.drive_folder).split('/').slice(1), year = global.GVC_DRIVE_RULES.LISTING_FOLDER.test(s[s.length - 1] || '');
    return s.slice(year ? -3 : -2).join(', ') || String(r.drive_folder);
  }

  function html(ctx) {
    var r = ctx.row, m = mode(ctx), esc = ctx.esc;
    var body;
    if (ctx.canFolder && ctx.kind === 'listing') seed(ctx);
    if (m === 'none') body = '<p class="soft">' + (r.drive_folder ? 'The folder link is broken.' + (ctx.canEdit ? ' Relink it from the top of the page.' : '') : 'No Drive folder linked yet.' + (!ctx.canFolder && JP.addFiles.may(ctx) ? ' Ops can make it.' : '')) + '</p>';
    else if (m === 'scan') body = scanBody(ctx);
    else body = '<p class="soft skel-wait" data-reading>' + (m === 'checking' ? 'Checking Drive…' : 'Reading the folder…') + '</p>';
    return '<div class="card" id="folderCard"' + (JP.addFiles.telling(ctx) ? ' data-open' : '') + '><div class="card-h"><div><h2>Folder</h2></div>' + (r.drive_folder && r.folder_state !== 'broken' ? '' : '<span class="card-n' + (r.drive_folder ? ' soon' : '') + '">' + (r.drive_folder ? 'Moved or renamed' : 'None yet') + '</span>') + '</div>' +
      (r.drive_folder ? '<p class="soft" data-folder-name>' + esc(nameOf(r)) + '</p><div class="fbtn"><button class="b sm" type="button" data-copy-folder>' + ctx.I('link') + 'Copy Drive link</button>' + JP.addFiles.button(ctx) + '</div>' + JP.addFiles.html(ctx) : '') + earlierHtml(ctx) + (JP.stepAsk && ctx.kind === 'listing' ? '<div id="folderStep">' + JP.stepAsk.folder(ctx) + '</div>' : '') + mismatchLines(ctx) +
      '<div id="folderBody">' + body + '</div>' + (ctx.canFolder && ctx.kind === 'listing' ? '<div class="fmk" id="folderMake">' + makeHtml(ctx) + '</div>' : '') + '<p class="soft" id="folderMsg" role="status" style="font-size:13px;margin-top:8px">' + esc(msgs.folder || '') + '</p></div>';
  }

  function wire(host, ctx) {
    var msg = host.querySelector('#folderMsg');
    if (ctx.canFolder && ctx.kind === 'listing') wireMake(host, ctx);
    JP.addFiles.wire(host, ctx);
    if (JP.stepAsk) JP.stepAsk.wireFolder(host, ctx);
    host.querySelectorAll('[data-copy-folder]').forEach(function (b) {
      b.addEventListener('click', function () { copyLink(ctx.row, null, null, msg, b).then(function () { msgs.folder = msg.textContent; }); });
    });
    if (mode(ctx) !== 'live') return;
    folder(ctx).then(function (x) {
      var b = host.querySelector('#folderBody');
      if (b) { b.innerHTML = liveBody(x, ctx); if (!x.tree.broken) JP.files.wire(b, ctx, x.tree); }
      var late = catchingUp(x, ctx);
      if (!late || lookedAgain[late.id]) return;
      lookedAgain[late.id] = true;
      global.setTimeout(function () {
        var body = function () { return global.document.getElementById('folderBody'); };   // the card may have been drawn again since
        if (!body()) return;
        again(ctx).then(function (y) {
          var n = body();
          if (n && !n.contains(global.document.activeElement)) { n.innerHTML = liveBody(y, ctx); if (!y.tree.broken) JP.files.wire(n, ctx, y.tree); }
        }, function () { /* what is drawn stays */ });
      }, global.__jobPollMs ? global.__jobPollMs * 4 : 15000);
    }, function (e) {
      var b = host.querySelector('#folderBody');
      if (b) b.innerHTML = '<p class="fmsg" role="alert">' + ctx.esc(e.timeout ? FAIL : e.message) + '</p><button class="b sm" type="button" data-again>Try again</button>';
      var again = b && b.querySelector('[data-again]');
      if (again) again.addEventListener('click', function () { forget(ctx); if (JP.redraw) JP.redraw(); });
    });
  }

  JP.folder = { html: html, wire: wire, freshNext: freshNext };
})(window);
