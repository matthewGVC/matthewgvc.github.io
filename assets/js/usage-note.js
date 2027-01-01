/* assets/js/usage-note.js: the owner's one line when the desktop app's questions to Claude were stopped in the last day: the daily limit was
   reached, Claude's side turned them down, or the Claude Code on the PC is signed out. The app records a stop once a day (helper/usage.js);
   the plain sentence for it is words.js's. The Errors page shows every stop; the Overview shows only a sign-out, which waits on a person.

     GVC_USAGE.show(el, { can, call, signedOutOnly }) → Promise, never rejects: the page works without the line
     GVC_USAGE.stopped(el, { can, call }) → the same, for the stop at 50 emails or notices in an hour (0077): what stopped it, when, and the
       button that starts automatic changes again. The Errors page shows it, to the owner only */
(function () {
  'use strict';
  var DAY = 24 * 3600e3, SIGNED_OUT = /is signed out/;
  function show(el, o) {
    el.hidden = true;
    if (!o.can) return Promise.resolve();
    return o.call('/rest/v1/sync_runs?select=started_at,ok,errors&kind=eq.usage&order=started_at.desc&limit=1').then(function (rows) {
      var r = (rows || [])[0];
      if (!r || r.ok !== false || Date.now() - Date.parse(r.started_at) > DAY) return;
      var why = String((r.errors && r.errors[0] && r.errors[0].detail) || '').replace(/[.\s]+$/, '');
      if (window.GVC_WORDS) why = GVC_WORDS.plain(why);
      if (o.signedOutOnly && !SIGNED_OUT.test(why)) return;
      el.textContent = (/only that waits until tomorrow$/.test(why) ? 'New calendar events are waiting: ' : 'The calendar and folder guesses are paused: ') + (why || 'questions to Claude were stopped for the day') + '. Nothing is lost.';
      el.hidden = false;
    }).catch(function () { /* the page works without it */ });
  }
  function stopped(el, o) {
    el.hidden = true;
    if (!o.can) return Promise.resolve();
    return o.call('/rest/v1/notices?select=id,at,job&stop=is.true&cleared_at=is.null&limit=1').then(function (rows) {
      var s = (rows || [])[0]; if (!s) return;
      var t = new Date(s.at), when = t.toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      el.innerHTML = '<span></span><button class="b sm" type="button">Start them again</button>';
      var say = el.firstChild, b = el.lastChild;
      say.textContent = 'Automatic changes have stopped. They could have told more than 50 people in an hour. It happened ' + when + ' New York time. The one that stopped it: ' + s.job + '. What people do themselves still goes through, and what is waiting is kept, except a Sunday email: one that waits past Sunday night isn’t sent.';
      b.onclick = function () {
        b.disabled = true;
        o.call('/rest/v1/rpc/clear_stop', { method: 'POST', body: JSON.stringify({ p_id: s.id }) }).then(function () {
          say.textContent = 'Automatic changes will start again within a minute.'; b.remove();
        }, function () { b.disabled = false; say.textContent = 'That didn\'t save, so they are still stopped. Try again.'; });
      };
      el.hidden = false;
    }).catch(function () { /* the page works without it */ });
  }
  window.GVC_USAGE = { show: show, stopped: stopped };
})();
