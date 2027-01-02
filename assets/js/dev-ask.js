/* ============================================================
   START A DEVELOPMENT, the browser side: asking Matt's desktop, and how an ask is going (R12, migration 0054). Shared by the form
   (workspace/start-development/) and Make its Asana project on a development's page (job-page/dev-project.js). The rules and words are dev-start.js.

     GVC_DEV_ASK.readSwitch()     → Promise<{ markets, existing, away }>, from the sync_state row 'start-dev'; no market when missing, stale or off
     GVC_DEV_ASK.get(id)          → Promise<ask | null>
     GVC_DEV_ASK.unfinished()     → Promise<[ask]>: those waiting, working or stopped, newest first, at most 30 ([] before 0054); not a stopped
                                    one whose address has a later one that is done
     GVC_DEV_ASK.send(form, agreed) → Promise<{ req, joined }>: one row; joined when that address was already asked for
     GVC_DEV_ASK.warn(o)          the warning before a start that copies Asana's template, and the only button that says yes to it (notices_ok). The app
                                  makes nothing for a dated ask without that yes. o = { after: what it takes the place of, kind, go: the button's
                                  words, yes(), no() } → { close() }. Nothing is sent by drawing it, by Go back, or by a page loaded again
     GVC_DEV_ASK.forDev(id)       → Promise<[ask] | null>: every ask about one development, newest first; null when they can't be read
     GVC_DEV_ASK.sendProject(dev, day, agreed) → Promise<{ req, joined }>: Make its Asana project; joined when one was already open, and joinedSay(req, day, me) says whose and for which day
     GVC_DEV_ASK.press(what, id, agreed, near) → Promise<true | false>: 'retry' · 'check' · 'clear' · 'away' (put it away); near: req.near_found, what the app stopped at, when the press says it is none of them (0108); false when it had already moved
     GVC_DEV_ASK.open(req)        → true while something is still to happen (waiting, working, or a check asked for)
     GVC_DEV_ASK.card(host, req, o) draws how it is going, and changes only what moved when drawn again, so a screen reader hears it.
                                  o = { may, retry, owner, mine, away, behind, since, preview, slug, busy, err }: may they press at all, is the switch
                                  on for it, and what stateOf asks (dev-start.js)
   Needs property-library.js (GVC_PROPS) and dev-start.js; styles in assets/css/dev-start.css.
   ============================================================ */
(function (global) {
  'use strict';
  var P = function () { return global.GVC_PROPS; }, F = function () { return global.GVC_DEV_START; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var NOT_YOURS = 'Only the owner, admins and ops managers can start a development, each in their own markets.';
  var MAYBE = 'No answer came back, so it may have been sent. Reload the page to see.';
  var LINE_TAKEN = 'That pipeline line is gone or already has a development. Reload the page.';

  function readSwitch() {
    return P().call('/rest/v1/sync_state?kind=eq.' + F().SWITCH_KIND + '&select=kind,checked_at,ok,detail&limit=1').then(function (r) { return F().switchOf(r && r[0]); }, function () { return F().switchOf(null); });
  }
  function rows(q) { return P().call('/rest/v1/dev_requests?' + q + '&select=*').then(function (r) { return r || []; }); }
  /* one ask. made: how much of a new development is there already, whatever its step says (0 nothing, 1 its page, 2 its folder too); left out when that can't be read */
  function get(id) {
    return rows('id=eq.' + encodeURIComponent(id) + '&limit=1').then(function (r) {
      var q = r[0]; if (!q) return null;
      if (q.ask !== 'new' || !q.dev_project_id || q.status === 'done') return q;
      return P().call('/rest/v1/dev_projects?id=eq.' + encodeURIComponent(q.dev_project_id) + '&select=drive_folder&limit=1').then(function (d) { q.made = d && d[0] ? (d[0].drive_folder ? 2 : 1) : 0; return q; }, function () { return q; });
    }, function () { return null; });
  }
  function unfinished() {
    return rows('status=in.(waiting,working,failed)&order=asked_at.desc&limit=30').then(function (list) {
      if (!list.some(function (a) { return a.status === 'failed' && !F().mayExist(a); })) return list;
      return P().call('/rest/v1/dev_requests?status=eq.done&order=asked_at.desc&limit=100&select=ask,market,address,town,dev_project_id,asked_at,status').then(function (done) { return F().stillOpen(list, done || []); }, function () { return list; });
    }, function () { return []; });
  }
  /* the database's reasons (0054), each as what is true and what to do */
  var REASONS = [
    [/not finished/, function () { return 'This development isn’t finished being started. Open it under “Not finished yet”, on Start a development, first.'; }],
    [/already has a project/, function () { return 'This development already has an Asana project. Reload the page to see it.'; }],
    [/not started here/, function () { return F().SAY.notStartedHere; }],
    [/may have been made/, function () { return 'An Asana project may already have been made for this development. Open it under “Not finished yet”, on Start a development, and press Check Asana again.'; }],
    [/not a live development/, function () { return F().SAY.notLive; }],
    [/no such development/, function () { return 'This development isn’t here any more. Reload the page.'; }],
    [/no such listing/, function () { return 'The house it was going to use isn’t here any more. Reload the page.'; }],
    [/start date out of range/, function () { return F().SAY.startRange; }],
    [/notices not agreed/, function () { return F().SAY.unwarned; }],
    [/another ask is open/, function () { return F().SAY.other; }],
    [/pipeline line/, function () { return LINE_TAKEN; }]
  ];
  function plain(e) {
    var m = String((e && e.message) || '');
    if (e && e.status === 401) return new Error(global.GVC_WORDS.ranOut('It wasn’t sent'));   // never "only the owner…" to someone who may
    if (e && e.status === 403 || /not allowed|row-level security|permission/i.test(m)) return new Error(NOT_YOURS);
    for (var i = 0; i < REASONS.length; i++) if (REASONS[i][0].test(m)) return new Error(REASONS[i][1]());
    if (e && (e.signIn || e.unsent && e.reach || /^Couldn't reach sign-in/.test(m))) return new Error(m);   // stopped before anything was sent: signed out, offline
    // no answer, or a server's trouble: the ask may be saved, and the desktop app works it. Never "not sent" (as GVC_DEV_ASKS.said)
    if (e && !e.unsent && (!e.status || e.status >= 500)) return new Error(MAYBE);
    return new Error('It could not be sent. Try again in a minute.');
  }
  function send(form, agreed) {
    var row = F().rowOf(form); if (row.start_on && agreed === true) row.notices_ok = true;
    return P().call('/rest/v1/dev_requests', { method: 'POST', prefer: 'return=representation', body: JSON.stringify(row) }).then(function (r) { return { req: r && r[0], joined: false }; }, function (e) {
      if (!e || e.status !== 409) throw plain(e);
      return unfinished().then(function (list) {
        var q = list.filter(function (x) { return x.ask === 'new' && x.market === row.market && F().tidy(x.address).toLowerCase() === row.address.toLowerCase(); })[0];
        if (!q) throw plain(null);
        return { req: q, joined: true };
      });
    });
  }
  function forDev(id) { return rows('dev_project_id=eq.' + encodeURIComponent(id) + '&order=asked_at.desc&limit=20').then(null, function () { return null; }); }
  function sendProject(d, startOn, agreed) {
    return P().call('/rest/v1/dev_requests', { method: 'POST', prefer: 'return=representation', body: JSON.stringify(Object.assign({ ask: 'project', market: d.market, dev_project_id: d.id, start_on: startOn, name: d.label }, agreed === true ? { notices_ok: true } : {})) }).then(function (r) { return { req: r[0], joined: false }; }, function (e) {
      if (!e || e.status !== 409) throw plain(e);
      return forDev(d.id).then(function (list) { var q = (list || []).filter(function (x) { return x.status === 'waiting' || x.status === 'working'; })[0]; if (!q) throw plain(null); return { req: q, joined: true }; });
    });
  }
  function press(what, id, agreed, near) {
    return P().call('/rest/v1/rpc/' + { retry: 'retry_dev_request', check: 'check_dev_request', clear: 'clear_dev_request', away: 'put_away_dev_request' }[what], { method: 'POST', body: JSON.stringify(Object.assign({ p_id: id }, what === 'retry' && agreed === true ? { p_notices_ok: true } : {}, what === 'retry' && (near || []).length ? { p_different: near.map(function (x) { return x.key; }) } : {})) }).then(function (r) { return r === true; }, function (e) { throw plain(e); });
  }
  /* someone had asked first: who, and for which day, since theirs is the one being made and the day just typed isn't used */
  function joinedSay(req, startOn, me) {
    var W = global.GVC_WORDS, mine = !!me && me === req.asked_name, who = mine ? 'You' : req.asked_name || 'Someone';
    return who + ' already asked for this' + (req.start_on ? ', with construction starting ' + W.date(req.start_on, { year: true }) : '') + '.' + (req.start_on && req.start_on !== startOn ? ' That is the day it will use, not ' + W.date(startOn, { year: true }) + '.' : '') + ' Here is how it is going.';
  }
  /* which template the desktop app will copy for a development already here (dev-make.js kindOf); null when its own facts don't say, and then the notices can't be counted */
  function kindOf(d) {
    var k = d && (d.facts || {}).kind;
    return !d ? null : k === 'multi' ? 'building' : k === 'sfh' || global.GVC_WS.homesOf(d) || d.house_listing_id ? 'house' : null;
  }
  /* ---------- the warning before the notices ---------- */
  function warn(o) {
    var box = document.createElement('div'), born = Date.now(), up = born, over = false, go = null, doc = document;
    box.className = 'ds-warn'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Before it starts');
    box.innerHTML = '<p class="ds-hint" role="status" tabindex="-1">Checking how many Asana notices this could send.</p><div class="ds-acts"><button class="b" type="button" data-warn="no">Go back</button></div>';
    o.after.hidden = true; o.after.insertAdjacentElement('afterend', box); box.querySelector('p').focus({ preventScroll: true });
    function close() { if (over) return; over = true; doc.removeEventListener('keydown', esc1); box.remove(); o.after.hidden = false; }
    function back() { close(); if (o.no) o.no(); }
    // Escape wherever the focus is, but not one that closes something on top of it
    function esc1(e) { if (!box.isConnected) return doc.removeEventListener('keydown', esc1); if (e.key === 'Escape' && !e.defaultPrevented && !over) back(); }
    doc.addEventListener('keydown', esc1);
    P().call('/rest/v1/sync_state?kind=eq.' + F().NOTICE_KIND + '&select=kind,checked_at,ok,detail&limit=1').then(function (r) { return F().noticesOf(r && r[0], o.kind); }, function () { return null; }).then(function (c) {
      if (over || !box.isConnected) return;
      var w = F().warning(c);
      box.innerHTML = '<h3 tabindex="-1">' + esc(w.title) + '</h3>' + (w.who ? '<ul>' + w.who.map(function (x) { return '<li><span>' + esc(x[0]) + '</span><small>' + esc(x[1]) + '</small></li>'; }).join('') + '</ul>' : '') +
        w.lines.map(function (t) { return '<p>' + esc(t) + '</p>'; }).join('') +
        '<div class="ds-acts"><button class="b" type="button" data-warn="no">Go back</button><button class="b primary" type="button" data-warn="yes">' + esc(o.go) + '</button></div>';
      var sel = global.getSelection && global.getSelection(); if (sel && !/^(INPUT|TEXTAREA)$/.test((doc.activeElement || {}).tagName)) sel.removeAllRanges();   // a double press of the first button would leave it all marked blue
      up = Date.now(); go = box.querySelector('[data-warn="yes"]');
      box.querySelector('h3').focus({ preventScroll: true }); box.scrollIntoView({ block: 'nearest' });
    });
    box.addEventListener('click', function (e) {
      var b = e.target.closest('[data-warn]'); if (!b || over) return;
      e.stopPropagation();
      if (b !== go) { if (Date.now() - born < 400) return; return back(); }   // a double press of the first button never lands on Go back
      if (Date.now() - up < 700) return;   // the second half of a double press is not a yes
      close(); o.yes();
    });
    box.addEventListener('keydown', function (e) { if (e.repeat && e.key === 'Enter') e.preventDefault(); });
    return { close: close, holds: function (el) { return box.contains(el); } };
  }
  function open(req) { return !!req && (req.status === 'waiting' || req.status === 'working' || F().checking(req)); }

  var LABEL = { open: 'Open its page', retry: 'Try again', check: 'Check Asana again', clear: 'Clear this', away: 'Put this away' };
  function put(el, html) { if (el.getAttribute('data-was') !== html) { el.innerHTML = html; el.setAttribute('data-was', html); } }
  function card(host, req, o) {
    o = o || {};
    var v = F().stateOf(req, { owner: o.owner, mine: o.mine, away: o.away, behind: o.behind, since: o.since }), id = String(req.id);
    if (host.getAttribute('data-ask') !== id) {
      host.setAttribute('data-ask', id);
      host.innerHTML = '<h2 class="ds-title" tabindex="-1" data-p="title"></h2><div data-p="lead" role="status"></div><ol class="ds-steps" data-p="steps" aria-live="polite"></ol><div data-p="next"></div><div class="ds-acts" data-p="acts"></div><p class="ds-err" role="alert" data-p="err"></p>';
    }
    var at = function (k) { return host.querySelector('[data-p="' + k + '"]'); };
    host.setAttribute('data-state', v.state);
    put(at('title'), esc(v.title));
    put(at('lead'), (o.note ? '<p class="ds-lead" data-joined>' + esc(o.note) + '</p>' : '') + v.lead.map(function (t, i) { return '<p class="' + (i === 0 && /maybe|refused|stopped/.test(v.state) ? 'ds-first' : 'ds-lead') + '">' + esc(t) + '</p>'; }).join(''));
    var ol = at('steps');
    ol.hidden = !v.steps;
    (v.steps || []).forEach(function (s, i) {
      var li = ol.children[i] || ol.appendChild(document.createElement('li'));
      li.setAttribute('data-state', s.state);
      put(li, '<i aria-hidden="true"></i><span>' + esc(s.name) + '</span> <small>' + esc(s.word) + '</small>');
    });
    while (ol.children.length > (v.steps || []).length) ol.removeChild(ol.lastChild);
    // what the app stopped at, each with its way in, where the page can draw it
    put(at('next'), v.state === 'stopped' && (req.near_found || []).length && global.GVC_NEAR_ASK ? global.GVC_NEAR_ASK.html(req.near_found, {}) : v.next.length ? '<ul class="ds-next">' + v.next.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' : '');
    var first = true, dis = o.preview || o.busy ? ' disabled' : '';
    var btns = v.buttons.map(function (b) {
      if (b === 'open') return o.slug ? '<a class="b primary" href="../job/?dev=' + esc(encodeURIComponent(o.slug)) + '">' + LABEL.open + '</a>' : '';
      if (!o.may || (b === 'retry' && !o.retry)) return '';
      var near = b === 'retry' && (req.near_found || []).length, cls = first && b !== 'away' && !near ? 'b primary' : 'b'; first = false;
      return '<button class="' + cls + '" type="button" data-press="' + b + '"' + dis + '>' + LABEL[b] + '</button>' + (near ? '<button class="b" type="button" data-press="retry" data-different="1"' + dis + '>It’s a different one: try again</button>' : '');   // the plain one is for after somebody has linked or renamed it
    }).join('');
    put(at('acts'), btns + (o.preview && /data-press/.test(btns) ? '<span class="ds-pre">Preview only</span>' : ''));
    put(at('err'), esc(o.err || ''));
    return v;
  }

  global.GVC_DEV_ASK = { readSwitch: readSwitch, get: get, unfinished: unfinished, forDev: forDev, send: send, sendProject: sendProject, joinedSay: joinedSay, press: press, kindOf: kindOf, warn: warn, open: open, card: card, NOT_YOURS: NOT_YOURS };
})(window);
