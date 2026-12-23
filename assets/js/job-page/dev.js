/* ============================================================
   JOB PAGE: a development's milestones (spec §2.9, S10, D66, D67; new developments, 2026-12).

     GVC_JP.dev.html(ctx)            → the Milestones card
     GVC_JP.dev.wire(host, ctx)      → its ticks

   D66's 18 milestones fill in by themselves (assets/js/dev-milestones.js): each says where it came from
   (Asana, Elliman, the South Street folder, or ticked by Matt), an approximate day reads "about", and one
   still under way reads "in progress since". Slips come from next_milestone.slips keyed by the Asana task
   gid. The owner ticks one by hand with a date; Untick turns it down (an off entry), so no source fills it
   again, and Restore lets the sources fill it once more. Turned down shows to the owner only. A development
   that is one house (D141, ctx.sfh) with a schedule shows HOUSE_KEYS: its build is the Schedule card's.
   A version conflict reloads the row and tries once more.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var ticking = null;   // { key, on, msg } the milestone being ticked, kept across a reload
  // a single-house development with a schedule: the land and the house, then the sale (its build is the Schedule card's)
  var HOUSE_KEYS = ['landClosed', 'architecturals', 'permits', 'finishes', 'listingAgreement', 'showingAssets', 'listedUnits', 'contractsSales', 'closedOut'];
  var SOURCE = { Asana: 'From Asana', Elliman: 'From Elliman', SSDG: 'From the South Street folder' };

  /* the slips of one milestone: its own Asana task, and the tasks linked to it in asana_map */
  function slipsOf(row, key) {
    var s = (row.next_milestone && row.next_milestone.slips) || {}, ms = (row.milestones || {})[key] || {};
    var gids = [].concat(ms.asanaGid ? [ms.asanaGid] : [], ((row.asana_map || {})[key]) || []);
    var seen = {}, count = 0, days = 0;
    gids.forEach(function (g) {
      if (seen[g] || !s[g]) return; seen[g] = true;
      count += +s[g].count || 0; days += +s[g].days || 0;
    });
    if (!count) return '';
    return 're-dated ' + count + ' time' + (count === 1 ? '' : 's') + (days ? ', ' + (days > 0 ? '+' : '') + days + ' day' + (Math.abs(days) === 1 ? '' : 's') : '');
  }

  /* what one entry says: its day (or since when it has been under way) and where it came from */
  function wordsOf(W, x, owner) {
    if (x.off) return { w: '', sub: owner ? ['Turned down' + (x.by ? ' by ' + x.by : '') + (x.at ? ', ' + W.fmtDay(String(x.at).slice(0, 10)) : '')] : [] };
    var w = x.inProgress && x.seen ? 'in progress since ' + W.fmtDay(x.seen)
      : x.on ? (x.approx ? 'about ' : '') + W.fmtDay(x.on) + (x.done ? '' : ' (planned)') : x.done ? 'done' : '';
    var sub = [];
    if (x.source === 'Matt') sub.push('Ticked by ' + (x.confirmedBy || 'hand'));
    else if (SOURCE[x.source]) sub.push(SOURCE[x.source]);
    else if (x.asanaGid) sub.push('From Asana');
    return { w: w, sub: sub };
  }

  function html(ctx) {
    var W = ctx.W, I = ctx.I, esc = ctx.esc, r = ctx.row, j = ctx.job, ms = r.milestones || {}, nx = [];
    var keys = ctx.sfh && r.schedule ? HOUSE_KEYS : W.DEV_KEYS;
    // the schedule's own next step when there is one (dev-build.js lateAndNext); a day that has passed is late, never next
    var B = global.GVC_DEVBUILD, step = r.schedule && B ? B.lateAndNext(B.workItems(r.schedule), W.today()).next : null;
    var next = step ? { label: step.name, on: step.dueOn } : j.next && !(r.schedule && j.next.overdue) ? j.next : null;
    if (next) nx.push('<span class="dmk planned' + (next.overdue ? ' over' : '') + '">' + esc((next.overdue ? 'Late: ' : 'Next: ') + next.label + (next.on ? ', ' + W.fmtDay(next.on) : '')) + '</span>');
    if (j.construction) nx.push('<span>' + esc('Construction ' + j.construction.done + ' of ' + j.construction.total) + '</span>');
    // a single-house development opens Asana from the page header only
    return '<div class="card" id="msCard"><div class="card-h"><div><h2>Milestones</h2><p>Filled in from Asana, the South Street folders and Elliman.' +
      (keys === HOUSE_KEYS ? ' The land, the house and the sale; the build is in the Schedule.' : '') +
      (ctx.canEdit ? ' Tick one by hand with the day it happened, or untick one that\'s wrong.' : '') + '</p></div>' +
      (j.asanaUrl && !ctx.sfh && !ctx.slim ? '<a class="b sm" href="' + esc(j.asanaUrl) + '" target="_blank" rel="noopener">' + I('arrow') + 'Open in Asana</a>' : '') + '</div>' +
      '<div class="dates" id="devNext" style="margin:0 0 10px">' + (nx.join('') || '<span>No next milestone yet.</span>') + '</div>' +
      (j.construction ? '<div class="cons" style="margin-bottom:12px"><i style="width:' + (j.construction.done / j.construction.total * 100) + '%"></i></div>' : '') +
      '<p class="fmsg" id="msMsg" role="alert">' + esc((ticking && ticking.msg) || '') + '</p>' +
      '<ul class="log" id="msList">' + keys.map(function (k) {
        var x = ms[k] || {}, slip = slipsOf(r, k), said = wordsOf(W, x, ctx.canEdit), done = x.done && !x.off;
        var sub = said.sub.concat(slip && !x.off ? [slip] : []);
        var act = '';
        if (ctx.canEdit) {
          if (ticking && ticking.key === k) {
            act = '<span class="mtick"><input class="inp" type="date" id="msDate" aria-label="Day ' + esc(W.DEV_LABEL[k]) + ' happened" value="' + esc(ticking.on) + '">' +
              '<button class="b primary sm" type="button" id="msSave">Save</button><button class="b sm" type="button" id="msCancel">Cancel</button></span>';
          } else if (x.off) act = '<button class="b sm" type="button" data-restore="' + k + '" aria-label="Let the sources fill ' + esc(W.DEV_LABEL[k]) + ' again">Restore</button>';
          else if (done || x.inProgress) act = '<button class="b sm" type="button" data-untick="' + k + '" aria-label="Untick ' + esc(W.DEV_LABEL[k]) + '">Untick</button>';
          else act = '<button class="b sm" type="button" data-tick="' + k + '" aria-label="Tick ' + esc(W.DEV_LABEL[k]) + '">Tick</button>';
        }
        return '<li data-ms="' + k + '"' + (x.off && ctx.canEdit ? ' class="off"' : '') + '><span class="dt' + (done ? ' m' : x.inProgress && !x.off ? ' ip' : '') + '"></span><div>' + esc(W.DEV_LABEL[k]) +
          sub.map(function (s) { return '<small>' + esc(s) + '</small>'; }).join('') + '</div><span class="mr"><span class="w">' + esc(said.w) + '</span>' + act + '</span></li>';
      }).join('') + '</ul></div>';
  }

  function wire(host, ctx) {
    var W = ctx.W;
    var redraw = function () { host.innerHTML = html(ctx); wire(host, ctx); };
    var msg = host.querySelector('#msMsg');
    // one milestone, on top of the freshest row; a version conflict reloads (JP.save does) and tries once more
    var save = function (key, make, note) {
      host.querySelectorAll('#msList button').forEach(function (b) { b.disabled = true; });
      msg.textContent = 'Saving…';
      var attempt = function (tries) {
        var r = (ctx.currentRow && ctx.currentRow()) || ctx.row;
        var ms = JP.clone(r.milestones || {}), before = ms[key] || null, next = make(before);
        if (next) ms[key] = next; else delete ms[key];
        return JP.save('dev_projects', r, { milestones: ms }, [{ field: 'milestones', old_value: before, new_value: next, note: note }])
          .catch(function (e) { if (e && e.conflict && !tries) return attempt(1); throw e; });
      };
      return attempt(0).then(function () { ticking = null; return JP.reload(); }, function (e) {
        if (ticking) ticking.msg = e.message;
        var m = global.document.getElementById('msMsg');
        if (m) m.textContent = e.message;
        if (!e.conflict) host.querySelectorAll('#msList button').forEach(function (b) { b.disabled = false; });
      });
    };
    var who = global.GVC_PROPS.realName(ctx.me);
    host.querySelectorAll('[data-tick]').forEach(function (b) {
      b.addEventListener('click', function () { ticking = { key: b.dataset.tick, on: W.today(), msg: '' }; redraw(); });
    });
    // Untick turns it down: no source fills it again until Restore
    host.querySelectorAll('[data-untick]').forEach(function (b) {
      var k = b.dataset.untick;
      b.addEventListener('click', function () { save(k, function () { return { done: false, off: true, by: who, at: new Date().toISOString() }; }, W.DEV_LABEL[k] + ' turned down.'); });
    });
    host.querySelectorAll('[data-restore]').forEach(function (b) {
      var k = b.dataset.restore;
      b.addEventListener('click', function () { save(k, function () { return null; }, W.DEV_LABEL[k] + ': the sources may fill it again.'); });
    });
    var d = host.querySelector('#msDate');
    if (!d || !ticking) return;
    d.addEventListener('change', function () { ticking.on = d.value; });
    host.querySelector('#msCancel').addEventListener('click', function () { ticking = null; redraw(); });
    host.querySelector('#msSave').addEventListener('click', function () {
      var on = d.value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(on)) { msg.textContent = 'Pick the day it happened.'; return; }
      if (on > W.today()) { msg.textContent = 'That day hasn\'t come yet. Pick the day it happened.'; return; }
      ticking.on = on;
      var k = ticking.key;
      save(k, function (prev) {
        // a day picked by hand is exact; an Asana gid stays so its slips still show
        var next = { done: true, on: on, source: 'Matt', confirmedBy: who, confirmedAt: new Date().toISOString() };
        if (prev && prev.asanaGid) next.asanaGid = prev.asanaGid;
        return next;
      }, W.DEV_LABEL[k] + ' ticked by hand: ' + W.fmtDay(on) + '.');
    });
  }

  JP.dev = { html: html, wire: wire, slipsOf: slipsOf, wordsOf: wordsOf, HOUSE_KEYS: HOUSE_KEYS };
})(window);
