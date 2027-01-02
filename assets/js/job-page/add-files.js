/* ============================================================
   JOB PAGE: Add files, on the Folder card (docs/superpowers/plans/…-front-end-3-add-a-file.md, on Matt's machine).

     GVC_JP.addFiles.may(ctx)           may this person add files to this listing (who-sees.js markFiles, 0096)
     GVC_JP.addFiles.button(ctx)        the button beside Copy Drive link
     GVC_JP.addFiles.html(ctx)          where its panel and the last ask's line are drawn
     GVC_JP.addFiles.wire(host, ctx)
     GVC_JP.addFiles.open(ctx, tool)    opens the panel on one piece (the Marketing row's button, kit.js)
     GVC_JP.addFiles.telling(ctx)       is an ask waiting, or ended in the last day: the card starts open (ws-collapse.js)
     GVC_JP.addFiles.openMark(ctx)      the listing's ask that is waiting or being worked on, or null

   The page can't write to Drive. It opens the right folder there and the person puts the file in. For photos, plans and films that is
   all. For a showsheet, brochure, postcard or sign the page then lists that one folder; they tick what is the current version, read
   what will happen in words, and press Make current. That adds a file_marks row, and the desktop app names those files the standard
   way and moves the rest to the folder's Archive (helper/file-marks.js). Files are told apart by their Drive id. Nothing is ticked
   for them, nothing is guessed from a date, and nothing is ever deleted.
   What is open, chosen and ticked is kept here, outside what is drawn, so a redraw of the page loses none of it.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var M = function () { return global.GVC_FILE_MARKS; };
  var LOOK_MS = 10 * 1000, DAY = 24 * 3600 * 1000, HOUR = 3600 * 1000, RECONNECT = /needs one click/;
  /* what can be added: the folder its files go in (the standard's own names, drive-rules.js) and, for a piece, its tool. Every name a folder goes
     by is drive-rules.js's: photoSet for the photo sets */
  var MEDIA = [
    { key: 'finals', label: 'Finals', group: 'Photos', top: 'Photos', sub: '5 Finals' }, { key: 'edits', label: 'Edits', group: 'Photos', top: 'Photos', sub: '2 Edits' },
    { key: 'selects', label: 'Selects', group: 'Photos', top: 'Photos', sub: '6 Selects' }, { key: 'raw', label: 'Raw', group: 'Photos', top: 'Photos', sub: '1 Raw' },
    { key: 'branded', label: 'Branded', group: 'Floorplan', top: 'Floorplan', sub: 'Branded' }, { key: 'unbranded', label: 'Unbranded', group: 'Floorplan', top: 'Floorplan', sub: 'Unbranded' },
    { key: 'design', label: 'Reference to draw from', group: 'Floorplan', top: 'Floorplan', sub: 'Design' }, { key: 'video', label: 'Video', group: 'Film', top: 'Video' }
  ];
  var PIECE = { showsheet: 'Showsheet', brochure: 'Brochure', 'postcard-listed': 'Just Listed postcard', 'postcard-sold': 'Just Sold postcard', signage: 'For Sale sign' };
  var SAY = { 'not allowed': 'You can\'t do this on this listing.', 'not this': 'This listing doesn\'t have that piece.', 'no folder': 'This listing has no Drive folder yet.',
    'shared folder': 'Another listing uses this same folder, so the files can\'t be sorted from here.', busy: 'Files are already being sorted for this listing. Try again when that\'s done.',
    making: 'A piece is being made for this listing. Try again when it\'s done.', 'folder busy': 'This listing\'s folder is being made. Try again when it\'s done.',
    'too many': 'That\'s as many as the team can do in a day. Try again tomorrow.', 'bad value': 'Those files can\'t be used. Look again, then tick them again.' };
  var kept = {};   // listing id → what this page remembers

  function st(ctx) { var k = ctx.row.id; return kept[k] || (kept[k] = { open: false, what: '', seen: null, ticks: {}, reading: false, at: 0, bad: '', busy: false, msg: '', shared: undefined, timer: null, since: 0, n: 0 }); }
  function preview(ctx) { return !!(ctx.me && ctx.me.preview); }
  function may(ctx) {
    var r = ctx.row || {};
    return !!(M() && ctx.see && ctx.kind === 'listing' && !ctx.dev && r.side !== 'buy' && ctx.see.can('markFiles', r.market || null) && !/^South Street/i.test(r.drive_folder || ''));
  }
  /* the pieces this listing can have (kit.js pieceTools, and mark_files in the database) */
  function tools(ctx) {
    var r = ctx.row, rental = r.kind === 'rental';
    return Object.keys(PIECE).filter(function (t) { return t === 'showsheet' || t === 'brochure' || (!rental && (t !== 'signage' || global.GVC_MARKETS.signage(r.market))); });
  }
  /* an ask the office computer never took, or gave up on, reads as ended: the database closes it only when the next one comes (file_marks_tidy, 0096: the same times and words) */
  function told(m) {
    var age = function (t) { return Date.now() - (Date.parse(t) || 0); };
    if (m.status === 'waiting' && age(m.asked_at) > HOUR) return Object.assign({}, m, { status: 'failed', error: 'The office computer was off, so nothing was moved. Press again.' });
    if (m.status === 'working' && +m.tries >= 3 && age(m.beat_at || m.asked_at) > HOUR / 12) return Object.assign({}, m, { status: 'failed', error: 'The office computer stopped before this was finished. Look in the folder, then press again.' });
    if (m.status === 'working' && age(m.beat_at || m.asked_at) > HOUR / 12) return Object.assign({}, m, { halted: true });   // off half way: it goes on by itself, or is cancelled (0101)
    return m;
  }
  function openMark(ctx) { return (ctx.marks || []).map(told).filter(function (m) { return m.status === 'waiting' || m.status === 'working'; })[0] || null; }
  function newestMark(ctx) { var m = (ctx.marks || [])[0]; return m ? told(m) : null; }
  function recent(m) { return !!m && Date.now() - (Date.parse(m.done_at || m.asked_at) || 0) < DAY; }
  function sig(ctx) { return JSON.stringify((ctx.marks || []).map(told).map(function (m) { return [m.id, m.status, !!m.halted]; })); }
  function home(ctx) { return global.GVC_DRIVE_RULES.homeOf(ctx.row); }
  function labelOf(ctx) { var c = ctx.row.core || {}; return M().label([c.address, c.unit].filter(Boolean).join(' ')) || M().label(ctx.row.label); }   // as helper/file-marks-run.js names them
  function today() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }   // New York's day, as the desktop app reads the moment it was asked
  function asMe(u) { return global.GVC_PROPS && global.GVC_PROPS.asMe ? global.GVC_PROPS.asMe(u) : u; }
  function plural(n, one) { return n + ' ' + one + (n === 1 ? '' : 's'); }
  function link(ctx, url, words, cls) { return '<a data-af-open class="' + (cls || 'link') + '" href="' + ctx.esc(asMe(url)) + '" target="_blank" rel="noopener">' + words + '</a>'; }
  function list(names, esc) { return names.map(function (n) { return '<li data-raw>' + esc(n) + '</li>'; }).join(''); }

  function button(ctx) {
    return may(ctx) && ctx.row.drive_folder && ctx.row.folder_state === 'linked' ? '<button class="b sm" type="button" data-add-files aria-expanded="' + st(ctx).open + '" aria-controls="addFiles">' + ctx.I('plus') + 'Add files</button>' : '';
  }

  /* ---------- where photos, plans and films go ---------- */
  function mediaHtml(ctx, m, tree) {
    var esc = ctx.esc, R = global.GVC_DRIVE_RULES, kids = function (n) { return (n && n.children || []).filter(function (c) { return c.kind === 'directory' && !c.skipped; }); };
    var is = function (want) { return function (c) { return R.photoSet(want) ? R.photoSet(c.name) === R.photoSet(want) : c.name.trim().toLowerCase() === want.toLowerCase() || R.standardName(c.name) === want; }; };
    if (tree.broken) return '<p class="fmk-state bad" role="alert">The listing\'s folder was moved, renamed or deleted in Drive.</p>';
    var top = kids(tree).filter(is(m.top))[0], deep = top ? [] : [].concat.apply([], kids(tree).filter(function (c) { return R.isDealFolder(c.name) || /^marketing$/i.test(c.name.trim()); }).map(function (d) {
      return kids(d).filter(is(m.top)).map(function (n) { return { n: n, in: d.name }; }); }));
    if (deep.length > 1) return (tree.url ? '<div>' + link(ctx, tree.url, ctx.I('arrow') + 'Open the folder in Drive', 'b primary') + '</div>' : '') +
      '<p class="fmk-state">' + esc('There\'s a ' + m.top + ' folder in ' + deep.map(function (x) { return x.in; }).join(' and in ') + '. Put the files in the one for this listing.') + '</p>';
    if (deep.length) top = deep[0].n;
    var at = top && m.sub ? kids(top).filter(is(m.sub))[0] : top;
    var missing = !top ? m.top : !at ? m.sub : '', place = at || top || tree, url = place && place.url;
    var say = missing ? 'There\'s no ' + missing + ' folder yet. Make one there named ' + missing + (missing === m.top && m.sub ? ', with one inside it named ' + m.sub : '') + ', and put the files in it.' : 'Put the files there. That\'s all: they show here the next time the page is opened.';
    return (url ? '<div>' + link(ctx, url, ctx.I('arrow') + 'Open the folder in Drive', 'b primary') + '</div>' : '<p class="fmk-note">Open the listing\'s folder in Drive.</p>') + '<p class="fmk-state">' + esc(say) + '</p>';
  }

  /* ---------- a piece's folder ---------- */
  function sortNew(files) { return files.slice().sort(function (a, b) { return (Date.parse(b.created) || 0) - (Date.parse(a.created) || 0) || a.name.localeCompare(b.name, undefined, { numeric: true }); }); }
  /* two files of one name and one day: the time and the size tell them apart */
  function more(x) {
    var kb = x.size ? x.size / 1024 : 0;
    return ' at ' + new Date(x.created).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) + (kb ? ', ' + (kb >= 1024 ? (kb / 1024).toFixed(1) + ' MB' : Math.max(1, Math.round(kb)) + ' KB') : '');
  }
  function split(S) { var on = [], off = []; sortNew(S.seen.files).forEach(function (f) { (S.ticks[f.id] ? on : off).push(f); }); return { on: on, off: off }; }
  function wordsBefore(ctx, S) {
    var esc = ctx.esc, x = split(S);
    if (!x.on.length) return '<p class="fmk-note">Tick the current version: one PDF, a PDF and its design file, or a front and a back.</p>';
    if (x.on.length > 6) return '<p class="fmk-state bad">Six files at most. Untick some.</p>';
    if (x.off.length > 200) return '<p class="fmk-state bad">There are too many older files here to move at once. Move some to Archive in Drive first.</p>';
    var P = M().PIECES[S.what], to = M().newNames(x.on, { prefix: P.prefix, label: labelOf(ctx), date: S.day = today(), taken: [] });
    return '<div class="fmk-state"><b>' + (to.length === 1 ? 'This becomes' : 'These become') + '</b><ul class="af-names">' + list(to.map(function (n) { return n.name; }), esc) + '</ul></div>' +
      '<div class="fmk-state">' + (x.off.length ? '<b>' + (x.off.length === 1 ? 'This moves' : 'These ' + x.off.length + ' move') + ' to Archive</b><ul class="af-names">' + list(x.off.map(function (f) { return f.name; }), esc) + '</ul><p class="fmk-note">If Archive already has a file of that name, (2) is added to this one\'s.</p>' : 'Nothing moves to Archive.') + '</div>';
  }
  function pieceHtml(ctx, S) {
    var esc = ctx.esc, P = M().PIECES[S.what], f = S.seen, again = '<button class="b" type="button" data-af-look' + '>Look again</button>';
    if (S.bad) return badHtml(ctx, S);
    if (!f) return '<p class="soft" data-af-reading>Reading the folder…</p>';
    var into = function (u, primary) { return u ? link(ctx, u, ctx.I('arrow') + 'Open the folder in Drive', 'b' + (primary ? ' primary' : '')) : ''; };
    if (f.state === 'none') return '<div class="fbtn">' + into(f.jobUrl, true) + again + '</div><p class="fmk-state">There\'s no ' + esc(P.make) + ' folder yet. Make one there named ' + esc(P.make) + ', put the file in it, then come back here.</p>';
    if (f.state === 'inside') return '<div class="fbtn">' + into(f.jobUrl, true) + again + '</div><p class="fmk-state">Its only ' + esc(P.make) + ' folder is inside a year\'s folder: ' + esc(f.names.join('; ')) + '. Make one named ' + esc(P.make) + ' at the top of the listing\'s folder, put the file in it, then come back here.</p>';
    if (f.state === 'several') return '<div class="fbtn">' + into(f.jobUrl, true) + again + '</div><p class="fmk-state">' + (f.names.length > 1 ? 'There are ' + f.names.length + ' folders for this: ' + esc(f.names.join('; ')) + '.' : 'There are two folders here with almost the same name: ' + esc(f.names[0]) + '.') + ' Put the files in one of them and give the other a different name, then look again.</p>';
    var twin = {}, key = function (x) { return x.name.toLowerCase() + '|' + (x.created ? JP.drive.day(x.created) : ''); };
    f.files.forEach(function (x) { twin[key(x)] = (twin[key(x)] || 0) + 1; });
    var rows = sortNew(f.files).map(function (x) {
      var pic = x.thumb ? '<img src="' + esc(x.thumb.replace(/=s\d+[^=]*$/, '') + '=s160') + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : ctx.I(/\.(jpe?g|png|webp|gif|hei[cf]|tiff?)$/i.test(x.name) ? 'photo' : 'file');
      return '<li class="ff af" data-raw><label><input type="checkbox" data-af-tick="' + esc(x.id) + '"' + (S.ticks[x.id] ? ' checked' : '') + '><span class="ff-pic">' + pic + '</span><span class="ff-t"><span class="ff-n">' + esc(x.name) + '</span>' +
        (x.created ? '<span class="ff-k">Added to Drive ' + esc(JP.drive.day(x.created) + (twin[key(x)] > 1 ? more(x) : '')) + '</span>' : '') + '</span></label>' + (x.url ? '<span class="ff-b"><a class="b sm" data-af-open="' + esc(x.id) + '" href="' + esc(asMe(x.url)) + '" target="_blank" rel="noopener" aria-label="Open ' + esc(x.name) + '">' + ctx.I('arrow') + 'Open</a></span>' : '') + '</li>';
    }).join('');
    var aside = [f.held.private ? plural(f.held.private, 'other file') + ' here ' + (f.held.private === 1 ? 'is' : 'are') + ' left alone, as a word in the name reads as private or paperwork. If it\'s the one you added, rename it in Drive and look again.' : '',
      f.also ? 'There\'s another folder for this in ' + f.also + '. It isn\'t touched.' : '',
      f.held.other ? plural(f.held.other, 'file') + ' of the ' + (S.what === 'postcard-sold' ? 'Just Listed' : 'Just Sold') + ' card ' + (f.held.other === 1 ? 'stays' : 'stay') + ' where ' + (f.held.other === 1 ? 'it is' : 'they are') + '.' : '',
      f.loose ? plural(f.loose, 'file') + ' for this ' + (f.loose === 1 ? 'sits' : 'sit') + ' outside the folder. Move ' + (f.loose === 1 ? 'it' : 'them') + ' in to include ' + (f.loose === 1 ? 'it' : 'them') + '.' : ''].filter(Boolean);
    var x = split(S), stop = S.shared ? '<p class="fmk-state bad">' + esc(S.shared) + ' uses this same folder, so the files can\'t be sorted from here.</p>' : '';
    var can = x.on.length > 0 && x.on.length <= 6 && x.off.length <= 200 && !S.busy && !S.reading && !S.shared && S.shared !== undefined && !openMark(ctx) && !preview(ctx);
    return '<div class="fbtn">' + into(f.url, !f.files.length) + again + '</div><p class="fmk-state">' + (f.files.length ? 'Put the new file in that folder, then tick which files are the current version.' : 'The folder is empty. Put the file in it, then come back here.') + '</p>' +
      (rows ? '<ul class="ffs">' + rows + '</ul>' : '') + aside.map(function (t) { return '<p class="fmk-note" data-af-aside>' + esc(t) + '</p>'; }).join('') +
      (rows ? '<div class="fmk-form" data-af-before>' + wordsBefore(ctx, S) + '</div>' + stop + '<div class="fbtn"><button class="b primary" type="button" data-af-go' + (can ? '' : ' disabled') + '>Make current</button>' + (preview(ctx) ? ' <span class="sa-pre">Preview only</span>' : '') + '</div>' : '');
  }

  /* couldn't be read: a sign-in that ran out gets its own button, as on the other cards */
  function badHtml(ctx, S) {
    return '<p class="fmk-state bad" role="alert">' + ctx.esc(S.bad) + '</p><div class="fbtn">' + (RECONNECT.test(S.bad) ? '<button class="b primary" type="button" data-connect-drive>Connect Drive</button>' : '') +
      '<button class="b" type="button" data-af-look>Look again</button></div>';
  }

  /* ---------- the last ask ---------- */
  function markHtml(ctx, S) {
    var m = newestMark(ctx), esc = ctx.esc;
    if (!m || m.status === 'cancelled') return '';
    var name = PIECE[m.tool] || 'piece';
    if (!openMark(ctx) && (S.open || !recent(m))) return S.open && S.fresh === m.id ? ended(ctx, m, name) : '';
    var own = mine(ctx, m), who = m.asked_name && !(ctx.me && ctx.me.name === m.asked_name) ? ' ' + esc(m.asked_name) + ' asked.' : '';
    var stop = function (label) { return own ? '<div><button class="b sm" type="button" data-af-cancel="' + esc(m.id) + '"' + (preview(ctx) ? ' disabled' : '') + '>' + label + '</button></div>' : ''; };
    if (m.status === 'waiting') return say('waiting', '<b>Waiting for the office computer.</b> The ' + esc(name) + ' is next.' + who + ' You can leave this page. If the computer stays off for an hour, nothing moves.', stop('Cancel'));
    if (m.halted) return say('halted', '<b>The office computer stopped part way.</b> Some of the ' + esc(name) + '\'s files may have moved.' + who + ' It goes on by itself when it\'s back.' + (own ? ' Cancel to sort the files yourself.' : ''), stop('Cancel'));
    if (m.status === 'working') return say('working', '<b>Sorting the ' + esc(name) + '\'s files.</b>' + who + ' You can leave this page.');
    return ended(ctx, m, name);
  }
  function mine(ctx, m) { return ctx.me && (ctx.me.role === 'owner' || (!!ctx.me.name && ctx.me.name === m.asked_name)); }
  function say(state, html, more) { return '<p class="fmk-state' + (state === 'failed' ? ' bad' : '') + '" data-af-state="' + state + '" role="status" tabindex="-1">' + html + '</p>' + (more || ''); }
  function ended(ctx, m, name) {
    var esc = ctx.esc, r = m.result || {}, out = [];
    if (m.status === 'failed') return say('failed', '<b>The ' + esc(name) + '\'s files weren\'t sorted.</b> ' + esc(m.error || 'It stopped.'));
    if (m.status !== 'done') return '';
    var moved = (r.moved || []).length, left = r.left || [], stuck = left.filter(function (l) { return l.name; }).map(function (l) { return l.name; }), named = (r.unnamed || []).filter(Boolean);
    if (stuck.length) out.push('Couldn\'t be moved to Archive: ' + stuck.join(', ') + '. Move ' + (stuck.length === 1 ? 'it' : 'them') + ' in Drive.');
    if (left.length > stuck.length || (r.unnamed || []).length > named.length) out.push('A file renamed to something private was left alone.');
    if (named.length) out.push('Kept its old name, as it was open or couldn\'t be renamed: ' + named.join(', ') + '.');
    if (+r.gone) out.push(plural(+r.gone, 'file') + ' had gone from the folder by then.');
    if (+r.newcomers) out.push(plural(+r.newcomers, 'file') + ' arrived meanwhile and ' + (+r.newcomers === 1 ? 'was' : 'were') + ' left alone.');
    return say('done', '<b>The ' + esc(name) + ' is current.</b>' + (moved ? ' ' + plural(moved, 'older file') + ' moved to Archive. Moved the wrong one? It\'s in Archive, in ' + (/^[\w-]{10,}$/.test(m.folder_id || '') ? link(ctx, 'https://drive.google.com/drive/folders/' + m.folder_id, 'the same folder') : 'the same folder') + '.' : '')) +
      out.map(function (t) { return '<p class="fmk-note" data-af-note data-raw>' + esc(t) + '</p>'; }).join('');
  }

  /* ---------- the panel ---------- */
  function inner(ctx) {
    var S = st(ctx), esc = ctx.esc, out = markHtml(ctx, S), going = openMark(ctx);
    S.drawn = sig(ctx); S.openId = going && going.id;
    if (!S.open) return out + (S.msg ? '<p class="fmsg" role="alert" tabindex="-1" data-af-msg>' + esc(S.msg) + '</p>' : '');   // a Cancel that didn't go through
    var mode = JP.drive.mode(ctx);
    if (mode !== 'live') return out + '<div class="fmk-form af-box" data-af-panel>' + (mode === 'checking' ? '<p class="soft">Checking Drive…</p>' : '<p class="fmk-state"><button class="linkb" type="button" data-connect-drive>Connect Drive</button> to add files.</p>') + '</div>';
    var opt = function (v, l) { return '<option value="' + v + '"' + (S.what === v ? ' selected' : '') + '>' + esc(l) + '</option>'; }, groups = [];
    MEDIA.forEach(function (m) { if (groups.indexOf(m.group) === -1) groups.push(m.group); });
    var m = MEDIA.filter(function (x) { return x.key === S.what; })[0];
    return out + '<div class="fmk-form af-box" data-af-panel><label class="fmk-ask"><span class="lbl">What are you adding?</span><select class="inp" id="afWhat">' + opt('', 'Choose') +
      groups.map(function (g) { return '<optgroup label="' + g + '">' + MEDIA.filter(function (x) { return x.group === g; }).map(function (x) { return opt(x.key, x.sub ? g + ', ' + x.label.toLowerCase() : x.label); }).join('') + '</optgroup>'; }).join('') +
      '<optgroup label="Pieces">' + tools(ctx).map(function (t) { return opt(t, PIECE[t]); }).join('') + '</optgroup></select></label>' +
      (m ? '<div class="fmk-form" data-af-media>' + (S.tree ? mediaHtml(ctx, m, S.tree) : S.bad ? badHtml(ctx, S) : '<p class="soft">Reading the folder…</p>') + '</div>' : S.what ? '<div class="fmk-form" data-af-piece>' + pieceHtml(ctx, S) + '</div>' : '') +
      (S.msg ? '<p class="fmsg" role="alert" tabindex="-1" data-af-msg>' + esc(S.msg) + '</p>' : '') + '</div>';
  }
  function html(ctx) { return may(ctx) ? '<div class="fmk" id="addFiles">' + inner(ctx) + '</div>' : ''; }
  var now = null;   // the card on the page: { ctx }
  /* draws it again, the keyboard staying on the same control */
  function paint() {
    var box = document.getElementById('addFiles');
    if (!box || !now) return;
    var a = document.activeElement, in_ = a && box.contains(a), sel = '';
    if (in_) ['data-af-tick', 'data-af-look', 'data-af-go', 'data-af-cancel', 'data-af-open', 'id'].some(function (k) { var v = a.getAttribute(k); if (v === null) return false; sel = '[' + k + (v ? '="' + v + '"' : '') + ']'; return true; });
    box.innerHTML = inner(now.ctx);
    var b = document.querySelector('#folderCard [data-add-files]');
    if (b) b.setAttribute('aria-expanded', String(st(now.ctx).open));
    if (in_) { var to = (sel && box.querySelector(sel + ':not(:disabled)')) || box.querySelector('[data-af-state], [data-af-msg], #afWhat') || b; if (to) to.focus({ preventScroll: true }); }
  }

  /* reads the chosen folder as it is now. Only the newest read counts: the choice may change while one is on its way */
  function look(ctx) {
    var S = st(ctx), what = S.what, spec = M().PIECES[what], n = ++S.n, ours = function () { return S.n === n; };
    if (!what || JP.drive.mode(ctx) !== 'live') return Promise.resolve();
    S.bad = ''; S.reading = true; S.at = Date.now(); paint();
    if (global.GVC_DRIVE_WEB && global.GVC_DRIVE_WEB.fresh) global.GVC_DRIVE_WEB.fresh();   // what this page read before is not what is there now
    var fail = function (e) { if (!ours()) return; S.reading = false; S.bad = e.timeout ? JP.drive.FAIL : (e.message || 'Couldn\'t read the folder.'); paint(); };
    if (!spec) return JP.drive.again(ctx).then(function (x) { if (!ours()) return; S.reading = false; S.tree = x.tree; paint(); }, fail);
    var h = home(ctx), loose = function (name) { return global.GVC_HEALTH.topPieceKey(name, h) === what.replace(/-.*/, ''); };
    return Promise.all([JP.drive.timed(global.GVC_DRIVE.pieceFolder(ctx.row.drive_folder, { folder: spec.folder, held: function (x) { return M().held(x, h, what); }, loose: loose }, { timeoutMs: JP.drive.ms() })), sharedWith(ctx)]).then(function (r) {
      if (!ours()) return;
      S.reading = false; S.seen = r[0]; S.shared = r[1];
      var there = {}; (S.seen.files || []).forEach(function (f) { if (S.ticks[f.id]) there[f.id] = true; });
      S.ticks = there; paint();
    }, fail);
  }
  /* another open listing or pitch on this same folder (mark_files and may_make_piece refuse it too, by the same function): its name, or '' */
  function sharedWith(ctx) {
    return global.GVC_PROPS.call('/rest/v1/rpc/folder_also', { method: 'POST', body: JSON.stringify({ p_property: ctx.row.id }) }).then(function (name) { return name || ''; });
  }

  function choose(ctx, what) { var S = st(ctx); S.what = what; S.seen = null; S.tree = null; S.ticks = {}; S.msg = ''; S.bad = ''; S.fresh = null; S.n++; S.reading = false; paint(); if (what) look(ctx); }
  function open(ctx, tool) {
    if (!may(ctx)) return;
    now = { ctx: ctx };
    var S = st(ctx), last = newestMark(ctx), again = last && last.status === 'failed' && recent(last) && (!tool || tool === last.tool) && tools(ctx).indexOf(last.tool) !== -1;
    S.open = true; choose(ctx, tool || (again ? last.tool : ''));
    if (again) { S.fresh = last.id; paint(); }   // the same piece again, with why it failed still said
    var card = document.getElementById('folderCard'), sel = document.getElementById('afWhat'), shut = card && card.classList.contains('cz-shut') && card.querySelector(':scope > .cz-head .cz-btn');
    if (shut) shut.click();   // ws-collapse.js: a card starts folded, and everything in it is hidden
    if (tool && card) document.getElementById('addFiles').scrollIntoView({ block: 'start', behavior: global.matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
    if (sel) sel.focus({ preventScroll: true });
  }

  function send(ctx) {
    var S = st(ctx), x = S.seen && S.seen.state === 'one' ? split(S) : null, bare = function (f) { return { id: f.id, name: f.name }; };
    if (!x || !x.on.length || S.busy || preview(ctx)) return;
    if (S.day !== today()) { S.msg = 'It\'s a new day, so the names above have changed. Look at them, then press again.'; paint(); var at = document.querySelector('#addFiles [data-af-msg]'); if (at) at.focus(); return; }
    S.busy = true; S.msg = ''; paint();
    global.GVC_PROPS.call('/rest/v1/rpc/mark_files', { method: 'POST', body: JSON.stringify({ p_property: ctx.row.id, p_tool: S.what, p_folder: S.seen.id, p_keep: x.on.map(bare), p_move: x.off.map(bare), p_label: labelOf(ctx) }) }).then(function (m) {
      S.busy = false; S.open = false; S.fresh = m && m.id; S.sent = m && m.id;   // the ticks stay, in case it has to be pressed again
      if (m && m.id && ctx.marks) ctx.marks.unshift(m);
      paint(); follow(ctx);
      // the desktop app asks the database every 15 seconds, so nothing on this computer is asked (that would raise the browser's prompt about other apps)
      var to = document.querySelector('#addFiles [data-af-state]'); if (to) to.focus();
    }, function (e) { S.busy = false; S.msg = SAY[e && e.message] || (e && e.message) || 'It didn\'t go through.'; paint();
      if (e && e.message === 'busy') check(ctx).then(function () { follow(ctx); });   // somebody else's: its line shows, and this page says when it's done
      var to = document.querySelector('#addFiles [data-af-msg]'); if (to) to.focus(); });
  }
  function cancel(ctx, id) {
    st(ctx).msg = '';
    global.GVC_PROPS.call('/rest/v1/rpc/cancel_file_mark', { method: 'POST', body: JSON.stringify({ p_id: id }) }).then(function () { return check(ctx); }, function (e) { st(ctx).msg = 'It wasn\'t cancelled. Press Cancel again.'; paint(); });
  }
  var COLS = 'id,tool,folder_id,status,tries,beat_at,result,error,asked_name,asked_at,done_at';
  function read(ctx) { return global.GVC_PROPS.call('/rest/v1/file_marks?property_id=eq.' + encodeURIComponent(ctx.row.id) + '&select=' + COLS + '&order=asked_at.desc&limit=3'); }
  function check(ctx) {
    return read(ctx).then(function (rows) {
      var S = st(ctx), was = S.openId, ms = ctx.marks;   // what the page last said, as an ask can also end by its hour passing
      if (!Array.isArray(rows) || !ms) return;
      ms.splice.apply(ms, [0, ms.length].concat(rows));   // the page's own list, so every card reads the same
      if (was && !openMark(ctx)) {
        var m = ms.map(told).filter(function (x) { return x.id === was; })[0];
        S.fresh = was; S.msg = '';
        if (m && m.status === 'failed' && S.sent === was) { S.open = true; S.what = m.tool; }   // open again on the same piece, its ticks kept
        if (m && m.status !== 'cancelled') {
          S.seen = null; S.tree = null; S.bad = ''; S.n++; S.reading = false;   // the folder and the piece's record are new, or may be part way
          if (global.GVC_DRIVE_WEB && global.GVC_DRIVE_WEB.fresh) global.GVC_DRIVE_WEB.fresh();
          JP.drive.forget(ctx);
          if (JP.reload) { JP.reload(); return; }
          if (S.open) look(ctx);
        }
      }
      if (S.drawn !== sig(ctx)) paint();
    }, function () { /* the next look */ });
  }
  /* every 3 seconds for two minutes, then every 15: an ask waits up to an hour when the office computer is off */
  function follow(ctx) {
    var S = st(ctx), id = ctx.row.id;
    if (S.timer || !openMark(ctx)) return;
    S.since = S.since || Date.now();
    S.timer = setTimeout(function () {
      S.timer = null;
      if (!now || now.ctx.row.id !== id || !document.getElementById('addFiles')) return;
      check(now.ctx).then(function () { if (openMark(now.ctx)) follow(now.ctx); else S.since = 0; });
    }, global.__jobPollMs || (Date.now() - S.since < 120000 ? 3000 : 15000));
  }

  function wire(host, ctx) {
    var box = host.querySelector('#addFiles'), b = host.querySelector('[data-add-files]');
    if (!box) return;
    now = { ctx: ctx };
    var S = st(ctx);
    if (b) b.addEventListener('click', function () { if (S.open) { S.open = false; S.msg = ''; paint(); } else open(ctx, ''); });
    box.addEventListener('change', function (e) {
      if (e.target.id === 'afWhat') choose(ctx, e.target.value);
      var id = e.target.getAttribute('data-af-tick');
      if (id) { if (e.target.checked) S.ticks[id] = true; else delete S.ticks[id]; S.msg = ''; paint(); }
    });
    box.addEventListener('click', function (e) {
      var t = e.target.closest('button');
      if (!t || t.disabled) return;
      if (t.hasAttribute('data-af-look')) look(ctx);
      else if (t.hasAttribute('data-af-go')) send(ctx);
      else if (t.hasAttribute('data-af-cancel') && !preview(ctx)) cancel(ctx, t.getAttribute('data-af-cancel'));
    });
    if (S.open && S.what && !S.seen && !S.tree && !S.reading && (!S.bad || RECONNECT.test(S.bad))) look(ctx);
    follow(ctx);
  }
  /* back from Drive: the files were put there in another tab */
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible' || !now || !document.getElementById('addFiles')) return;
    var S = st(now.ctx);
    if (S.open && S.what && !S.reading && !S.busy && Date.now() - S.at > (global.__afLookMs || LOOK_MS)) look(now.ctx);
  });

  /* the Folder card starts open while there is something to say about an ask */
  function telling(ctx) { var m = newestMark(ctx); return may(ctx) && !!m && m.status !== 'cancelled' && (!!openMark(ctx) || recent(m)); }

  JP.addFiles = { may: may, telling: telling, COLS: COLS, button: button, html: html, wire: wire, open: open, tools: tools, sharedWith: sharedWith };
})(window);
