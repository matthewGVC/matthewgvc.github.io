/* assets/js/usage-note.js: the owner's one line when the desktop app's questions to Claude were stopped in the last day: the daily limit was
   reached, Claude's side turned them down, or the Claude Code on the PC is signed out. The app records a stop once a day (helper/usage.js);
   the plain sentence for it is words.js's. The Errors page shows every stop; the Overview shows only a sign-out, which waits on a person.

     GVC_USAGE.show(el, { can, call, signedOutOnly }) → Promise, never rejects: the page works without the line */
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
  window.GVC_USAGE = { show: show };
})();
