/* ============================================================
   JOB PAGE: the shoot, the footage and the video's OK, inside Marketing's Photos and Video rows (job_video, 0087).

     GVC_JP.videoLine.tail(ctx, key)   key: 'photos' or 'video' → { html, opens }: the foot of that row (empty until the reads are in), and whether there is a reason to open the row for it
     GVC_JP.videoLine.drawn()          the rows round them were drawn again (kit.js, when Drive has been read)
     GVC_JP.videoLine.wire(ctx)        reads the calendar's shoots and the saved line once each time the listing is loaded, then draws them

   The shoot's day comes from the calendar (assets/js/shoots.js) and nobody types it. Footage, a note and who OK'd the video are written through
   set_job_video() alone: a record, that no stage waits on and nobody is told of. What is half typed is kept here, outside what is drawn, and the
   foot is a [data-slot], so Drive arriving (kit.js) leaves it where it is. A read that failed shows nothing, never "No OK noted".
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {}, doc = global.document, S = {}, now = null, file = {}, wrote = 0;   // file: the video the row knows of, by listing: the row is drawn before the reads are asked for
  var KEYS = ['photos', 'video'];

  function on(ctx) { return ctx.kind === 'listing' && !!global.GVC_SHOOTS && !(ctx.slim && ctx.parent && !ctx.row.drive_folder); }   // an agent on a development's home with no folder gets no rows (kit.js)
  function may(ctx) { return !!(ctx.see && ctx.see.mayNoteVideo && ctx.see.mayNoteVideo(ctx.row, !!ctx.dev)); }
  function preview(ctx) { return !!(ctx.me && ctx.me.preview); }
  function here(ctx) { return S.id === ctx.row.id; }
  function person(id) { return (global.GVC_ROSTER || []).filter(function (p) { return p.id === id; })[0]; }
  /* was the file changed after that day? Google's own date moves when anything about a file is touched, a new name included, so last night's scan of the folder has to agree */
  function changedAfter(ctx, f, on) {
    if (!f || !f.modified || !(nyDay(f.modified) > on)) return false;
    if (f.clock !== 'google') return true;
    var same = (((ctx.row.scan || {}).pieces || {}).video || []).filter(function (x) { return x && x.name === f.name && !x.archived; });
    if (!same.length) return !!f.created && nyDay(f.created) > on;   // not there last night: put in Drive since the OK, or only renamed
    return same.some(function (x) { return !!x.modified && nyDay(x.modified) > on; });   // two cuts of one name: either may be the new one
  }
  function nyDay(v) { return global.GVC_WS.apptOf({ starts_at: v, market: 'NYC', all_day: true }).day; }
  /* when the listing's fresh folder began: a home back on the market. What was written before it was about the last time */
  function since(ctx) { var f = global.GVC_DRIVE_RULES.freshOf(ctx.row); return f && f.since ? String(f.since) : ''; }

  function savedHtml(ctx) {
    var esc = ctx.esc, v = S.saved, file = videoOf(ctx), out = '', from = since(ctx), fromDay = from && (from.length > 10 ? nyDay(from) : from);
    var last = ' <span class="vl-old">From the last time it was listed.</span>';
    var before = function (at) { return !!(from && at && Date.parse(at) < Date.parse(from)); };
    if (v && v.footage) out += '<div class="d">Footage: ' + esc(v.footage) + (before(v.footage_at) ? last : '') + '</div>';
    if (v && v.note) out += '<div class="d vl-note">' + esc(v.note) + (before(v.note_at) ? last : '') + '</div>';
    var old = !!(v && v.ok_on && fromDay && v.ok_on < fromDay);
    if (v && v.ok_by) {
      out += '<div class="d">' + esc((person(v.ok_by) || {}).name || 'Someone no longer on the team') + ' OK\'d the video on ' + esc(ctx.W.fmtDay(v.ok_on)) + (v.ok_noted_by ? ', noted by ' + esc(v.ok_noted_by) : '') + '.' + (old ? last : '') + '</div>';
      if (!old && cuts(ctx).some(function (f) { return changedAfter(ctx, f, v.ok_on); })) out += '<div class="d soon">The video changed after that OK.</div>';
    }
    if (file && !(v && v.ok_by && !old) && !ctx.W.isArchived(ctx.row)) out += '<div class="d">No OK noted' + (old ? ' for this video' : '') + '.</div>';
    return out;
  }
  function formHtml(ctx) {
    var esc = ctx.esc, f = S.form, off = S.busy || preview(ctx), t = nyDay(new Date().toISOString()), held = S.busy ? ' disabled' : '';   // nothing is typed or cancelled while it saves: the answer would be lost
    return '<div class="vl-f" id="vlForm"><label class="vl-wide"><span class="lbl">Where is the raw footage?</span><input class="inp" id="vlFootage" maxlength="200" value="' + esc(f.footage) + '"' + held + '></label>' +
      '<label class="vl-wide"><span class="lbl">Note</span><textarea class="inp" id="vlNote" maxlength="300" rows="2" aria-describedby="vlOpen"' + held + '>' + esc(f.note) + '</textarea></label>' +
      '<p class="soft vl-wide" id="vlOpen">The whole team sees this. No door codes or client names.</p>' +
      '<label><span class="lbl">Who OK\'d the video?</span><select class="inp" id="vlWho"' + held + '><option value="">Nobody yet</option>' + (global.GVC_ROSTER || []).map(function (p) { return '<option value="' + esc(p.id) + '"' + (f.who === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') +
      (f.who && !person(f.who) ? '<option value="' + esc(f.who) + '" selected>Someone no longer on the team</option>' : '') + '</select></label>' +
      '<label><span class="lbl">On which day?</span><input class="inp" id="vlDay" type="date" max="' + t + '" value="' + esc(f.day) + '"' + held + '></label>' +
      (S.msg ? '<p class="fmsg vl-wide" role="alert">' + esc(S.msg) + '</p>' : '') +
      '<div class="fbtn vl-wide"><button class="b primary" type="button" id="vlSave"' + (off ? ' disabled' : '') + '>Save</button><button class="b" type="button" id="vlShut"' + held + '>Cancel</button>' + (preview(ctx) ? ' <span class="sa-pre">Preview only</span>' : '') + '</div></div>';
  }
  function videoOf(ctx) { return file.id === ctx.row.id ? file.cur : null; }
  /* every current video there: the newest by Google's date may be the old cut, if that one was touched last */
  function cuts(ctx) { return file.id === ctx.row.id ? (file.all && file.all.length ? file.all : [file.cur]) : []; }
  function inner(ctx, key) {
    if (!on(ctx) || !here(ctx)) return '';
    var shoot = (S.shoots || {})[key], out = shoot ? '<div class="d">' + ctx.esc(shoot) + '</div>' : '';
    if (key !== 'video') return out;
    if (S.failed && !S.read) return out + (may(ctx) ? '<div class="d">The footage and the OK couldn\'t be read. Reload the page to try again.</div>' : '');
    if (!S.read) return out;
    if (S.form) return out + formHtml(ctx);
    return out + savedHtml(ctx) + (may(ctx) ? '<div class="kt-menu"><button class="b sm ghost" type="button" id="vlOpenForm">' + (S.saved ? 'Change' : 'Add footage or OK') + '</button></div>' : '');
  }
  /* cur: the current video, as the row knows it; all: every current one */
  function tail(ctx, key, cur, all) {
    if (KEYS.indexOf(key) === -1 || !on(ctx)) return null;
    if (key === 'video') file = { id: ctx.row.id, cur: cur || null, all: all || null };
    var h = inner(ctx, key);
    return { html: '<div class="kt-body vl" data-slot="vl-' + key + '">' + h + '</div>', opens: !!h || (key === 'video' && may(ctx)) };
  }
  function paint(to) {
    if (!now) return;
    var missing = false;
    KEYS.forEach(function (key) {
      var host = doc.querySelector('[data-slot="vl-' + key + '"]'), h = inner(now, key);
      if (host) host.innerHTML = h;
      var row = host && host.closest('.kt');
      if (h && !(row && row.querySelector('button.kt-row'))) missing = true;
    });
    if (missing && doc.getElementById('kitHost') && JP.redraw) JP.redraw();   // a grey row that had nothing in it can be opened now
    var el = to && doc.querySelector(to);
    if (el) el.focus({ preventScroll: true });
  }
  function wire(ctx) {
    now = ctx;
    if (!on(ctx)) return;
    var row = ctx.row, same = S.id === row.id;
    if (same && S.row === row) return;   // a redraw paints what is known; a reload brings a new row, and asks again
    S = { id: row.id, row: row, shoots: same ? S.shoots : null, saved: same ? S.saved : null, read: same && S.read, form: same ? S.form : null, msg: same ? S.msg : '', busy: same && S.busy, seen: same ? S.seen : null, was: same ? S.was : null, maybe: same ? S.maybe : null };
    var P = global.GVC_PROPS, id = encodeURIComponent(row.id), from = wrote;
    // each lands on its own: one that is slow or fails never holds the other back
    var landed = function () { if (S.form) paintShoots(); else paint(); };   // somebody is typing: only the other row is drawn
    P.call('/rest/v1/calendar_events?select=title,starts_at,ends_at,all_day,cancelled&property_id=eq.' + id + '&kind=eq.other_work&cancelled=is.false&order=starts_at.desc&limit=50').then(function (r) { if (S.row !== row) return; var back = Date.parse(since(ctx)); S.shoots = global.GVC_SHOOTS.lines((r || []).filter(function (e) { return !(Date.parse(e.starts_at) < back); }), row.market); landed(); /* a shoot from the last time it was listed isn't this one's */ }, function () { /* no line */ });
    P.call('/rest/v1/job_video?select=footage,footage_at,note,note_at,ok_by,ok_on,ok_noted_by,updated_at&property_id=eq.' + id).then(function (r) {
      if (S.row !== row || S.busy || from !== wrote) return;   // asked before a save: what the save answered is newer
      S.saved = (r || [])[0] || null; S.read = true; landed();
    }, function () { if (S.row === row) { S.failed = true; landed(); } });
  }
  /* the rows were drawn again round these: what they say of the file is said again, never over what somebody is typing, and the keyboard stays */
  function drawn() {
    if (!now || S.form) return;
    var at = doc.activeElement, id = at && at.closest && at.closest('.vl') ? at.id : '';
    KEYS.forEach(function (key) { var host = doc.querySelector('[data-slot="vl-' + key + '"]'), h = inner(now, key); if (host && host.innerHTML !== h) host.innerHTML = h; });
    if (id && doc.getElementById(id)) doc.getElementById(id).focus({ preventScroll: true });
  }
  function paintShoots() { var h = doc.querySelector('[data-slot="vl-photos"]'); if (h) h.innerHTML = inner(now, 'photos'); }

  /* no word back: it may have been saved. Said no to, or never sent, is not that */
  function lost(e) { return !(e && (e.signIn || e.unsent || (e.status && e.status < 500))); }
  function held(v) { v = v || {}; return { footage: v.footage || '', note: v.note || '', who: v.ok_by || '', day: v.ok_on || '' }; }
  function open() {
    var v = S.saved || {};
    S.form = held(v); S.was = held(v); S.seen = v.updated_at || null; S.msg = ''; S.maybe = null;
    paint('#vlFootage');
  }
  function save(ctx) {
    var f = S.form, mine = S;
    if (S.busy || preview(ctx)) return;
    if (!f.who !== !f.day) { S.msg = f.who ? 'Pick the day they OK\'d it.' : 'Pick who OK\'d it, or clear the day.'; paint(f.who ? '#vlDay' : '#vlWho'); return; }
    S.busy = true; S.msg = ''; wrote++; paint();
    var sent = { footage: f.footage.trim(), note: f.note.trim(), who: f.who, day: f.day }, unheard = false;
    var send = function () {
      return JP.drive.timed(global.GVC_PROPS.call('/rest/v1/rpc/set_job_video', { method: 'POST', body: JSON.stringify({ p_property: ctx.row.id, p_footage: sent.footage || null, p_note: sent.note || null, p_ok_by: sent.who || null, p_ok_on: sent.day || null, p_seen: S.seen }) }));
    };
    // no answer: it is sent once more, as saying what is there already is no clash (0087)
    send().then(null, function (e) { if (!lost(e) || S.id !== mine.id) throw e; unheard = true; return send(); }).then(function (r) {
      // what is there is our own, from the try before whose answer never came: that is no one else's change
      var ours = r && !r.ok && S.maybe && JSON.stringify(held(r.row)) === JSON.stringify(S.maybe);
      if (!ours || S.id !== mine.id) return r;
      S.seen = (r.row || {}).updated_at || null; S.was = held(r.row); S.maybe = null;
      return send();
    }).then(function (r) {
      if (S.id !== mine.id) return;
      S.busy = false; S.saved = r.row || null; S.maybe = null;
      if (r.ok) { S.form = null; paint('#vlOpenForm'); return; }
      // theirs is said in words. What was typed stays; what wasn't touched becomes theirs, so a second Save takes nothing of theirs away unseen
      S.seen = (r.row || {}).updated_at || null;
      var theirs = held(r.row), was = S.was;
      ['footage', 'note'].forEach(function (k) { if (f[k] === was[k]) f[k] = theirs[k]; });
      if (f.who === was.who && f.day === was.day) { f.who = theirs.who; f.day = theirs.day; }
      S.was = theirs;
      var t = r.row || {}, mine_ = [f.footage !== theirs.footage && 'footage', f.note !== theirs.note && 'note', (f.who !== theirs.who || f.day !== theirs.day) && 'OK'].filter(Boolean);
      S.msg = 'Someone changed this while you had it open. It now says: ' + ([t.footage && 'footage, ' + t.footage, t.note && 'note, ' + t.note, t.ok_by && ((person(t.ok_by) || {}).name || 'someone') + ' OK\'d it on ' + ctx.W.fmtDay(t.ok_on)].filter(Boolean).join('; ') || 'nothing') + '. ' + (mine_.length ? 'The boxes still hold your ' + mine_.join(' and ') + '. Save again to put yours in place of theirs, or Cancel to keep theirs.' : 'The boxes say the same now.');
      paint('#vlSave');
    }, function (e) {
      if (S.id !== mine.id) return;
      var m = String((e && e.message) || '');
      if ((unheard || lost(e) || S.maybe) && !/not allowed|bad value/.test(m)) {   // maybe: an earlier press may have landed, whatever stopped this one
        S.busy = false; if (unheard || lost(e)) S.maybe = sent; S.msg = 'No answer came back, so it may have saved. What you typed is still here: press Save again to make sure.';
        paint('#vlSave'); return;
      }
      S.busy = false; S.msg = /not allowed/.test(m) ? 'You can\'t change this on this listing.' : /bad value/.test(m) ? 'Something in it couldn\'t be saved. The day must be in the past year and not ahead.' : 'It didn\'t save. What you typed is still here: try again.';
      paint('#vlSave');
    });
  }
  doc.addEventListener('input', function (e) {
    var k = { vlFootage: 'footage', vlNote: 'note', vlWho: 'who', vlDay: 'day' }[e.target && e.target.id];
    if (k && S.form) S.form[k] = e.target.value;
  });
  doc.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.vl button');
    if (!b || !now || b.disabled) return;
    if (b.id === 'vlOpenForm') open(); else if (b.id === 'vlShut') { S.form = null; S.msg = ''; paint('#vlOpenForm'); if (S.maybe) { S.maybe = null; S.row = null; wire(now); } /* it may have saved: read again */ } else if (b.id === 'vlSave') save(now);
  });

  JP.videoLine = { tail: tail, drawn: drawn, wire: wire };
})(window);
