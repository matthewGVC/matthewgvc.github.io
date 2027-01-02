/* ============================================================
   JOB PAGE: the Showings card (stage 10, Task 8; stage 11d part 2).

     GVC_JP.showings.html(ctx)       → '' (the card draws itself, after it has read the calendar)
     GVC_JP.showings.wire(host, ctx) → reads this deal's showings and their feedback, then draws the card into host
                                       (or leaves host empty)
       ctx.row   the deal (properties row)
       ctx.dev   the development, when this listing is its one house
       ctx.kind  'listing': only a listing has showings

   Showings come from the calendar and from what people write down here (typed_showings, 0047); assets/js/showings.js
   joins the two and says which wait for feedback. The coming ones come first, then the past ones. Feedback on an event
   that is no longer shown (left the calendar, or is no showing any more) sits under "Dates no longer shown".
   Who may add feedback (GVC_CAL.canAdd) may also write a showing down, so for them the card is there on an empty listing
   too. An archived listing takes no new showing. A development's unit takes them like any listing,
   without the update for the owner: its owner is the developer.
   A read that fails is said, never drawn as "nothing here". Under View as nothing can be added or removed; an empty card is
   still drawn for a person who would have it, its button greyed, so the preview shows what they see (Matt, 2026-12-22).
   What is half written (the Add a showing form, a feedback box) is held in `half` and put back whenever the card is drawn again:
   saving anything else on the page draws the whole page.
   Titles, locations, names and feedback are the team's own words and are drawn inside data-words="raw".
   "This week's update for the owner" is for the same people, less an agent Asana only suggests: words for the listing's owner, which a person edits and sends from their
   own email (Matt, 2026-12-21). Nothing here sends anything.
   Nothing here writes to Google; feedback goes through add_feedback(), a showing through add_showing() and
   remove_showing().
   Needs: calendar-page.js (GVC_CAL, the parts the Calendar page shares), showings.js (GVC_SHOWINGS).
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var COLS = 'id,event_key,title,location,starts_at,ends_at,all_day,kind,cancelled,market,agent_ids,property_id,notes_feedback';
  var FB_COLS = 'id,event_key,property_id,text,by_initials,by_user,created_at';
  var TYPED_COLS = 'id,event_key,property_id,shown_on,shown_by,separate,by_initials,by_user,created_at';
  var OURS = 'listing_showing', BAD_DAY = 'Pick a day in the last 60 days.', EMPTY = 'Say who showed it, or what they said.';
  var half = { id: null, form: null, boxes: {}, busy: false, say: '' };   // boxes: { event key: text }; busy: a save is on its way, whichever drawing of the card sent it; say: why the last one was refused
  var now = null;   // the card on the page: a save that began on an earlier drawing of it ends here

  function dateWords(e) {
    var o = { weekday: 'short', month: 'short', day: 'numeric' };
    o.timeZone = e.typed ? 'UTC' : global.GVC_CAL.zoneOf(e);
    var at = new Date(e.typed ? e.day + 'T00:00:00Z' : e.starts_at), year = function (d, z) { return new Intl.DateTimeFormat('en-US', { timeZone: z, year: 'numeric' }).format(d); };
    if (year(at, o.timeZone) !== year(new Date(), 'America/New_York')) o.year = 'numeric';   // the year only when it isn't this one
    return new Intl.DateTimeFormat('en-US', o).format(at);
  }

  function wire(host, ctx) {
    if (!host || !ctx || ctx.kind !== 'listing' || !ctx.row || !global.GVC_CAL || !global.GVC_SHOWINGS) return;
    var CAL = global.GVC_CAL, S = global.GVC_SHOWINGS, P = global.GVC_PROPS, esc = ctx.esc, row = ctx.row, id = encodeURIComponent(row.id);
    var unit = !!row.dev_project_id && !ctx.dev && !ctx.lot;   // ctx.lot: a house on a two-home lot is a listing of its own
    var deal = { agentIds: (row.core && row.core.agentIds) || [], suggestedAgentIds: (row.core && row.core.suggestedAgentIds) || [], stage: row.stage || null, market: row.market };
    var list = [], fbs = [], fbOk = true, typedOk = true, who = null;
    if (half.id !== row.id) half = { id: row.id, form: null, boxes: {}, busy: false, say: '' };

    function today() { return S.dayOf(Date.now(), row.market); }
    function preview() { return !!(who && who.me && who.me.preview); }
    function mayAdd() { return !preview() && CAL.canAdd(who, {}, deal); }
    function speaks() { return !preview() && CAL.canAdd(who, {}, { agentIds: deal.agentIds, market: deal.market }); }   // for the listing, to its owner: an agent Asana only suggests doesn't
    function mayWrite() { return mayAdd() && typedOk && row.stage !== 'Archived'; }
    function wouldWrite() { return preview() && CAL.canAdd(who, {}, deal) && typedOk && row.stage !== 'Archived'; }
    function marks() { return typedOk && fbOk; }
    function el(sel) { return host.querySelector(sel); }

    /* ---------- drawing ---------- */
    function removeHtml(e) {
      var w = e.typed ? e : e.written;
      if (!w || preview() || !CAL.canRemove(who, w)) return '';
      return '<p class="shw-rm"><button class="cal-rm" type="button" data-shrm="' + esc(w.id) + '">' + (e.typed ? 'Remove' : 'Remove what was written here') + '</button> <span class="shw-rmsay" role="alert"></span></p>';
    }
    function rowHtml(e, waits) {
      var keys = [e.event_key].concat(e.written ? [e.written.event_key] : []);
      var mine = fbOk ? fbs.filter(function (x) { return keys.indexOf(x.event_key) !== -1; }) : null;
      return '<li class="cal-row' + (e.cancelled ? ' cancelled' : '') + '"><div class="cal-main">' +
        '<div class="cal-time">' + esc(dateWords(e)) + (e.typed ? '' : '<br><span class="soft">' + esc(CAL.when(e)) + '</span>') + '</div>' +
        '<div class="cal-what"><span class="cal-t"><span class="cal-ttl"' + (e.typed && !e.shown_by ? '' : ' data-words="raw"') + '>' + esc(e.typed ? e.shown_by || 'Showing' : global.GVC_WORDS.title(e.title)) + '</span></span>' +
        '<div class="cal-meta">' + (e.cancelled ? '<span class="chip stale">Canceled</span>' : '') + (waits ? '<span class="chip pre shw-wait">Needs feedback</span>' : '') +
        '<span class="chip made">' + esc(global.GVC_WORDS.kind(e.kind)) + '</span>' +
        (e.location ? '<span class="cal-loc" data-words="raw">' + esc(e.location) + '</span>' : '') + '</div></div>' +
        '<div class="cal-side">' + ((e.agent_ids || []).length ? global.GVC_FACES(e.agent_ids) : '') + '</div></div>' +
        '<div class="cal-more">' + CAL.detailHtml(preview() ? null : who, e, mine, deal) + removeHtml(e) + '</div></li>';
    }
    function formHtml() {
      var t = today();
      return '<div class="shw-new"><button class="b sm" type="button" id="shwAdd">Add a showing</button>' +
        '<div class="shw-form" id="shwForm" hidden>' +
        '<label><span>Day</span><input class="inp" type="date" id="shwDay" min="' + S.addDays(t, -60) + '" max="' + t + '"></label>' +
        '<label><span>Who showed it (agent and firm)</span><input class="inp" type="text" id="shwBy" maxlength="120" autocomplete="off"></label>' +
        '<label><span>What did they say?</span><textarea class="inp" id="shwText" maxlength="2000" aria-describedby="shwHint"></textarea></label>' +
        '<p class="soft" id="shwHint">No buyer names.</p>' +
        '<div class="shw-same" id="shwSame" role="status" hidden></div>' +
        '<div class="shw-b"><button class="b sm primary" type="button" id="shwSave">Save</button><button class="b sm" type="button" id="shwCancel">Cancel</button></div>' +
        '<p class="cal-msg" id="shwMsg" role="alert"></p></div></div>';
    }
    function updateHtml() {
      if (unit || !marks() || !speaks()) return '';
      return '<div class="shw-up"><button class="b sm" type="button" id="shwUp">This week\'s update for the owner</button><div id="shwUpBox" hidden></div></div>';
    }
    function draw() {
      var keys = {}; list.forEach(function (e) { keys[e.event_key] = 1; });
      var gone = fbs.filter(function (x) { return !keys[x.event_key] && !/^typed:/.test(x.event_key); });
      var lost = !typedOk && !list.length;
      if (!list.length && !gone.length && !lost && !mayWrite() && !wouldWrite()) { host.innerHTML = ''; return; }
      var kept = half.form, why = half.say, at = Date.now(), waits = marks() ? S.waiting(list, fbs, today()) : [];
      var ahead = function (e) { return !e.typed && Date.parse(e.ends_at || e.starts_at) >= at; };
      var next = list.filter(ahead).sort(function (a, b) { return Date.parse(a.starts_at) - Date.parse(b.starts_at); });
      var past = list.filter(function (e) { return !ahead(e); });
      var ul = function (rows) { return '<ul class="cal-list">' + rows.map(function (e) { return rowHtml(e, waits.indexOf(e) !== -1); }).join('') + '</ul>'; };
      host.innerHTML = '<div class="card" id="showingsCard"><div class="card-h"><div><h2>Showings</h2></div>' +
        (waits.length ? '<span class="card-n soon" id="showingsWait">' + esc(S.waitingLine(waits.length)) + '</span>' : !typedOk ? '' : '<span class="card-n" id="showingsN">' + (list.length || (gone.length ? 0 : 'None yet')) + '</span>') + '</div>' +
        '<p class="soft" id="shwNote" role="status"></p>' +
        (lost ? '<p class="soft" id="showingsLost">Couldn\'t load the showings right now. Reload the page.</p>' : '') +
        (!lost && !typedOk ? '<p class="soft" id="showingsPart">Couldn\'t load the showings the team wrote down. Reload the page.</p>' : '') +
        (!fbOk ? '<p class="soft" id="showingsNoFb">Couldn\'t load the feedback right now. Reload the page.</p>' : '') +
        (mayWrite() ? formHtml() : wouldWrite() ? '<p class="shw-new"><button class="b sm" type="button" disabled>Add a showing</button> <span class="soft">Preview only</span></p>' : '') + updateHtml() +
        (!list.length && !lost && !gone.length ? '<p class="soft" id="showingsNone">No showings recorded yet.</p>' : '') +
        (next.length ? '<h3 class="cal-sub">Coming up</h3>' + ul(next) : '') +
        (past.length ? '<h3 class="cal-sub">Past</h3>' + ul(past) : '') +
        (gone.length ? '<h3 class="cal-sub">Dates no longer shown</h3><ul class="cal-fl" id="showingsGone">' + CAL.removedHtml(gone) + '</ul>' : '') + '</div>';
      if (kept && el('#shwForm')) { openForm(kept); msg(why); lock(half.busy); }
      [].slice.call(host.querySelectorAll('.cal-detail')).forEach(function (d) {
        var box = d.querySelector('[data-fbtext]'), was = half.boxes[d.getAttribute('data-ev')];
        if (box && was) box.value = was;
      });
    }

    /* ---------- the form ---------- */
    function readForm() {
      var f = el('#shwForm');
      return f && !f.hidden ? { day: el('#shwDay').value, by: el('#shwBy').value, text: el('#shwText').value } : null;
    }
    function openForm(v) {
      el('#shwForm').hidden = false; el('#shwAdd').hidden = true;
      el('#shwDay').value = v ? v.day : today();
      if (v) { el('#shwBy').value = v.by; el('#shwText').value = v.text; }
      half.form = readForm();
      same();
    }
    function closeForm() {
      half.form = null; half.say = '';
      var f = el('#shwForm'); if (!f) return;
      f.hidden = true; el('#shwAdd').hidden = false;
      el('#shwBy').value = ''; el('#shwText').value = ''; msg('');
    }
    function msg(s) { var m = el('#shwMsg'); half.say = s || ''; if (m) m.textContent = half.say; }
    // the first showing of ours already on that day, in time order, or null
    function already(day) {
      return list.filter(function (e) { return e.kind === OURS && !e.cancelled && e.day === day; })
        .sort(function (a, b) { return (a.typed ? 1 : 0) - (b.typed ? 1 : 0) || Date.parse(a.typed ? a.created_at : a.starts_at) - Date.parse(b.typed ? b.created_at : b.starts_at); })[0] || null;
    }
    function same() {
      var e = already(el('#shwDay').value), box = el('#shwSame');
      box.hidden = !e; el('#shwSave').hidden = !!e; msg('');
      if (!e) { box.innerHTML = ''; return null; }
      var which = e.typed ? (e.shown_by ? ' <span data-words="raw">(' + esc(e.shown_by) + ')</span>' : '') : e.all_day ? '' : ' (' + esc(CAL.when(e)) + ')';
      box.innerHTML = '<p>There is already a showing on this day' + which + '.</p>' +
        '<button class="b sm primary" type="button" id="shwJoin" data-key="' + esc(e.event_key) + '">Add feedback to it</button><button class="b sm" type="button" id="shwOther">It\'s a different one</button>';
      return e;
    }
    function lock(on) {
      half.busy = on;
      ['#shwSave', '#shwJoin', '#shwOther', '#shwCancel'].forEach(function (s) { var b = el(s); if (b) b.disabled = on; });
    }
    function send(fn, body) {
      if (half.busy) return;
      lock(true); msg('');
      P.call('/rest/v1/rpc/' + fn, { method: 'POST', body: JSON.stringify(body) }).then(function () {
        now.lock(false); now.close();
        // the save went in, but it can't be shown: said outside the form, which has closed, so nobody writes it twice
        var unseen = function () { var n = now.el('#shwNote'); if (n) n.textContent = 'Saved. Reload the page to see it.'; };
        return now.read().then(function () { var b = now.el('#shwAdd'); if (!now.typedOk()) unseen(); else if (b) back('#shwAdd'); }, unseen);
      }, function (err) { now.lock(false); now.msg((err && err.message) || 'That didn\'t save.'); });
    }
    function save(separate) {
      var day = el('#shwDay').value, t = today();
      if (!day || day > t || day < S.addDays(t, -60)) { msg(BAD_DAY); return; }
      if (!separate && same()) return;
      var by = el('#shwBy').value.trim(), text = el('#shwText').value.trim();
      if (!by && !text) { msg(EMPTY); el('#shwBy').focus(); return; }   // it would count as a showing in the owner's update
      send('add_showing', { p_property: row.id, p_day: day, p_shown_by: by, p_text: text, p_separate: !!separate });
    }
    function join(key) {
      var text = el('#shwText').value.trim();
      if (text) { CAL.forget(key); send('add_feedback', { p_event_key: key, p_text: text }); return; }
      closeForm();
      var d = [].slice.call(host.querySelectorAll('.cal-detail')).filter(function (x) { return x.getAttribute('data-ev') === key; })[0];
      var box = d && d.querySelector('[data-fbtext]');
      if (box) box.focus();
    }
    function remove(btn, again) {
      var say = btn.parentNode.querySelector('.shw-rmsay'), was = btn.dataset.was || btn.textContent;
      if (!btn.dataset.armed) {
        btn.dataset.armed = '1'; btn.dataset.was = was; btn.textContent = 'Confirm?'; say.textContent = 'This also removes its feedback.';
        setTimeout(function () { if (btn.dataset.armed && !btn.disabled) { delete btn.dataset.armed; btn.textContent = was; say.textContent = ''; } }, 5000);
        return;
      }
      if (again) return;   // the second half of a double-click never confirms
      btn.disabled = true;
      P.call('/rest/v1/rpc/remove_showing', { method: 'POST', body: JSON.stringify({ p_id: btn.getAttribute('data-shrm') }) })
        .then(function () { return now.read().then(function () { back('#shwAdd'); }, function () { say.textContent = 'Removed. Reload the page to see it.'; }); },
          function (err) { btn.disabled = false; delete btn.dataset.armed; btn.textContent = was; say.textContent = (err && err.message) || 'That didn\'t save.'; });
    }
    // the control that was pressed went with the redraw: the keyboard goes to this one, else to the card, once ws-collapse.js has given it its button
    function back(sel) { setTimeout(function () { JP.held.back({ card: 'showingsCard', sel: sel }); }, 0); }
    function showUpdate() {
      var u = S.ownerUpdate({ address: row.label, list: list, feedback: fbs, now: Date.now() }), box = el('#shwUpBox');
      box.hidden = false; el('#shwUp').hidden = true;
      box.innerHTML = u.note ? '<p class="soft">' + esc(u.note) + '</p>'
        : '<textarea class="inp" id="shwUpText" rows="9" aria-label="This week\'s update"></textarea><p class="soft">Read it before you send it. It goes from your own email.</p>' +
          '<button class="b sm primary" type="button" id="shwUpCopy">Copy</button> <span class="soft" id="shwUpSay" role="status"></span>';
      if (!u.note) { el('#shwUpText').value = u.text; el('#shwUpText').focus(); }
    }
    function copy() {
      var t = el('#shwUpText'), say = el('#shwUpSay');
      var hand = function () { t.focus(); t.select(); say.textContent = 'Press Ctrl+C to copy it.'; };
      if (!global.navigator.clipboard) { hand(); return; }
      global.navigator.clipboard.writeText(t.value).then(function () { say.textContent = 'Copied.'; }, hand);
    }
    host.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.id === 'shwAdd') { openForm(); el('#shwDay').focus(); }
      else if (b.id === 'shwCancel') { closeForm(); el('#shwAdd').focus(); }
      else if (b.id === 'shwSave') save(false);
      else if (b.id === 'shwOther') save(true);
      else if (b.id === 'shwJoin') join(b.getAttribute('data-key'));
      else if (b.id === 'shwUp') showUpdate();
      else if (b.id === 'shwUpCopy') copy();
      else if (b.hasAttribute('data-shrm')) remove(b, e.detail > 1);
    });
    host.addEventListener('change', function (e) { if (e.target.id === 'shwDay') { half.form = readForm(); same(); } });
    host.addEventListener('input', function (e) {
      var d = e.target.matches('[data-fbtext]') && e.target.closest('.cal-detail');
      if (d) half.boxes[d.getAttribute('data-ev')] = e.target.value;
      else if (e.target.closest('#shwForm')) half.form = readForm();
    });

    /* ---------- reading ---------- */
    function read() {
      var typedRead = P.call('/rest/v1/typed_showings?select=' + TYPED_COLS + '&property_id=eq.' + id + '&order=shown_on.desc&limit=500').catch(function () { return null; });
      return Promise.all([
        P.call('/rest/v1/calendar_events?select=' + COLS + '&property_id=eq.' + id + '&kind=in.(' + CAL.SHOWN + ')&order=starts_at.asc&limit=500'),
        // read here and not through GVC_CAL.loadFeedback, which turns a failed read into an empty list
        P.call('/rest/v1/showing_feedback?select=' + FB_COLS + '&property_id=eq.' + id + '&order=created_at.desc&limit=2000').catch(function () { return null; }),
        typedRead
      ]).then(function (r) {
        fbOk = !!r[1]; typedOk = !!r[2];
        fbs = (r[1] || []).slice().reverse();
        list = S.join(r[0] || [], r[2] || []);
        return CAL.identity().then(function (w) { who = w; draw(); });
      });
    }
    now = { close: closeForm, read: read, lock: lock, msg: msg, el: el, typedOk: function () { return typedOk; } };
    JP.held.wait('showingsCard');   // the card comes after the calendar is read: the keyboard goes back to it then, not to the page's More
    var here = function () { setTimeout(function () { if (host.isConnected) JP.held.came('showingsCard'); }, 0); };   // after ws-collapse.js has given the card its button
    // a deal whose calendar can't be read (no reading role, or the read failed) has no card
    read().catch(function () { host.innerHTML = ''; }).then(here);
    CAL.wire(host, function (key) {
      var box = key && now.el('.cal-detail[data-ev="' + CSS.escape(key) + '"] [data-fbtext]');   // emptied of what was saved; anything typed since stays
      if (box && box.value) half.boxes[key] = box.value; else if (key) delete half.boxes[key];
      return now.read().catch(function () { var n = now.el('#shwNote'); if (n) n.textContent = 'Saved. Reload the page to see it.'; })
        .then(function () { back(key ? '[data-fbadd="' + CSS.escape(key) + '"]' : ''); });
    });
  }

  JP.showings = { html: function () { return ''; }, wire: wire };
})(window);
