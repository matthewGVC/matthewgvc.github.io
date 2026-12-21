/* ============================================================
   JOB PAGE: a development's own facts, the Development facts card (new-dev plan, A7). Host id #devFactsHost
   (#factsHost is a listing's Facts card).

     GVC_JP.devFacts.html(ctx)        → the card ('' where the page is slim: agents, the shared sign-in)
     GVC_JP.devFacts.wire(host, ctx)  → the owner's in-place edits and the status control
     GVC_JP.devFacts.stale(facts, today) → why the facts may be out of date, or ''

   ctx: { row, canEdit, slim, W, esc, me?, loading?, currentRow?() } as the other cards. Each fact shows where it
   came from ("From the fact sheet, checked 8 May"); a note says when the facts may be out of date (the
   completion (GVC_WS.devJob's: the fact, else the date Asana has open, marked From Asana) has passed, or they were last checked over 90 days ago). Diligence sits on one line. The owner
   edits a fact in place (save_job facts, source 'Matt') and sets the status: Active, Possible return,
   Finished (save_job status). A version conflict reloads the row and tries once more. No price, ever.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var FIELDS = [['town', 'Town'], ['units', 'Units'], ['completion', 'Completion'], ['developer', 'Developer'], ['architect', 'Architect'],
    ['builder', 'Builder'], ['interiors', 'Interiors'], ['size', 'Size'], ['website', 'Website']];
  var STATUS = [['active', 'Active'], ['dormant', 'Possible return'], ['finished', 'Finished']];
  var FROM = { 'Fact sheet': 'From the fact sheet', SSDG: 'From the South Street folders', Matt: 'Set by Matt' };
  var STALE_DAYS = 90;
  var editing = null;   // { key, value, msg } while the owner edits one fact

  var label = function (k) { return (FIELDS.filter(function (f) { return f[0] === k; })[0] || [k, k])[1]; };
  function addDays(d, n) { var x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); }

  /* the last day a completion like "Q4 2027", "2027", "Spring 2027" or "2027-06-30" can mean; null when it can't be read */
  function completionEnd(s) {
    s = String(s || '').trim();
    var m;
    if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s))) return s;
    if ((m = /^Q([1-4])\s*(\d{4})$/i.exec(s))) return m[2] + ['-03-31', '-06-30', '-09-30', '-12-31'][m[1] - 1];
    if ((m = /^(spring|summer|fall|autumn|winter)\s*(\d{4})$/i.exec(s))) return m[2] + { spring: '-06-20', summer: '-09-22', fall: '-12-21', autumn: '-12-21', winter: '-03-20' }[m[1].toLowerCase()];
    if ((m = /^(\d{4})$/.exec(s))) return m[1] + '-12-31';
    return null;
  }
  function stale(facts, today) {
    facts = facts || {};
    var end = completionEnd(facts.completion);
    if (end && end < today) return 'The completion date has passed, so these facts may be out of date.';
    if (facts.checkedOn && addDays(String(facts.checkedOn).slice(0, 10), STALE_DAYS) < today) return 'Last checked over 90 days ago, so these facts may be out of date.';
    return '';
  }
  function sourceLine(ctx, k) {
    var f = ctx.row.facts || {}, s = (f.sources || {})[k], W = ctx.W;
    if (!s) return '';
    var on = s.on || f.checkedOn;
    return (FROM[s.from] || 'From ' + s.from) + (on ? (s.from === 'Matt' ? ' on ' : ', checked ') + W.fmtDay(on) : '');
  }
  function valueHtml(ctx, k, v) {
    var esc = ctx.esc;
    if (k === 'website' && /^https:\/\/[^\s"'<>]+$/.test(String(v))) return '<a href="' + esc(v) + '" target="_blank" rel="noopener" data-raw>' + esc(String(v).replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '')) + '</a>';
    return '<span data-raw>' + esc(v) + '</span>';
  }

  function html(ctx) {
    if (ctx.slim) return '';
    var esc = ctx.esc;
    if (ctx.loading || !ctx.row) return '<div class="card" id="devFactsCard"><div class="card-h"><div><h2>Development facts</h2></div></div><div id="devFactsSkel"></div></div>';
    var r = ctx.row, f = r.facts || {}, W = ctx.W, job = W.devJob(r, W.today()), note = stale(Object.assign({}, f, { completion: job.completionOn }), W.today());
    var status = r.status || 'active';
    // the completion is the job's (workspace-data.js devJob): the fact, else the date Asana has open; an edit still starts from the fact
    var shownOf = function (k) { return k === 'completion' ? job.completion : f[k]; };
    var rows = FIELDS.filter(function (x) { return ctx.canEdit || shownOf(x[0]) != null && shownOf(x[0]) !== ''; }).map(function (x) {
      var k = x[0], v = shownOf(k), has = v != null && v !== '', src = !has ? '' : k === 'completion' && job.completionFrom ? 'From ' + job.completionFrom : sourceLine(ctx, k), act = '';
      if (ctx.canEdit) {
        if (editing && editing.key === k) {
          return '<li data-fact="' + k + '"><label for="dfIn">' + esc(x[1]) + '</label><span class="df-edit"><input class="inp" id="dfIn" ' + (k === 'units' ? 'type="number" min="1" step="1" inputmode="numeric"' : 'type="text"') +
            ' value="' + esc(editing.value) + '"><button class="b primary sm" type="button" id="dfSave">Save</button><button class="b sm" type="button" id="dfCancel">Cancel</button></span></li>';
        }
        act = '<button class="b sm" type="button" data-edit="' + k + '" aria-label="Edit ' + esc(x[1]) + '">Edit</button>';
      }
      return '<li data-fact="' + k + '"><span class="df-k">' + esc(x[1]) + '</span><div class="df-v">' + (has ? valueHtml(ctx, k, v) : '<span class="soft">Not set</span>') +
        (src ? '<small>' + esc(src) + '</small>' : '') + '</div>' + act + '</li>';
    }).join('');
    var dil = (f.diligence || []).filter(Boolean);
    var house = r.market === 'NJ' && f.kind === 'sfh';
    return '<div class="card" id="devFactsCard"><div class="card-h"><div><h2>Development facts</h2>' +
      (house && dil.length ? '<p>From the South Street folders.</p>' : '') + '</div>' +
      (ctx.canEdit ? '<div class="seg" role="group" aria-label="Status" id="dfStatus">' + STATUS.map(function (s) {
        return '<button type="button" data-status="' + s[0] + '" aria-pressed="' + (status === s[0]) + '">' + esc(s[1]) + '</button>';
      }).join('') + '</div>' : '<span class="chip pre">' + esc((STATUS.filter(function (s) { return s[0] === status; })[0] || STATUS[0])[1]) + '</span>') + '</div>' +
      (note ? '<p class="df-stale" id="dfStale">' + esc(note) + '</p>' : '') +
      '<p class="fmsg" id="dfMsg" role="alert">' + esc((editing && editing.msg) || '') + '</p>' +
      (rows ? '<ul class="log df-list" id="dfList">' + rows + '</ul>' : '<p class="soft" id="dfNone">No facts yet.</p>') +
      (dil.length ? '<p class="df-dil" id="dfDil"><span class="df-k">Diligence</span> ' + esc(dil.join(', ')) + '</p>' : '') + '</div>';
  }

  function wire(host, ctx) {
    var W = ctx.W;
    if (ctx.slim) return;
    if (ctx.loading || !ctx.row) { if (global.GVC_SKEL) global.GVC_SKEL.show(host.querySelector('#devFactsSkel'), 'line', 5); return; }
    var redraw = function () { host.innerHTML = html(ctx); wire(host, ctx); };
    var msg = host.querySelector('#dfMsg');
    var lock = function (on) { host.querySelectorAll('#devFactsCard button,#devFactsCard input').forEach(function (b) { b.disabled = on; }); };
    var fail = function (e) { if (editing) editing.msg = e.message; if (msg) msg.textContent = e.message; lock(false); };
    // one change on top of the freshest row; a version conflict reloads (JP.save does) and tries once more
    function attempt(make, tries) {
      var row = (ctx.currentRow && ctx.currentRow()) || ctx.row, m = make(row);
      return JP.save('dev_projects', row, m.set, m.changes).catch(function (e) {
        if (e && e.conflict && !tries) return attempt(make, 1);
        throw e;
      });
    }
    function done() { editing = null; return JP.reload ? JP.reload() : null; }

    host.querySelectorAll('[data-edit]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.dataset.edit, v = (ctx.row.facts || {})[k];
        editing = { key: k, value: v == null ? '' : String(v), msg: '' }; redraw();
        var i = host.querySelector('#dfIn'); if (i) i.focus();
      });
    });
    var inp = host.querySelector('#dfIn');
    if (inp && editing) {
      inp.addEventListener('input', function () { editing.value = inp.value; });
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') host.querySelector('#dfSave').click(); if (e.key === 'Escape') host.querySelector('#dfCancel').click(); });
      host.querySelector('#dfCancel').addEventListener('click', function () { editing = null; redraw(); });
      host.querySelector('#dfSave').addEventListener('click', function () {
        var k = editing.key, raw = inp.value.trim(), v = raw === '' ? null : raw;
        if (k === 'units' && v !== null) {
          if (!/^\d+$/.test(raw) || +raw < 1) { msg.textContent = 'Units is a whole number, 1 or more.'; return; }
          v = +raw;
        }
        if (k === 'website' && v !== null && !/^https:\/\/[^\s"'<>]+$/.test(v)) { msg.textContent = 'A website starts with https://'; return; }
        lock(true); msg.textContent = 'Saving…';
        attempt(function (row) {
          var facts = JP.clone(row.facts || {}), before = facts[k] == null ? null : facts[k];
          if (v === null) { delete facts[k]; if (facts.sources) delete facts.sources[k]; }
          else { facts[k] = v; facts.sources = facts.sources || {}; facts.sources[k] = { from: 'Matt', on: W.today() }; }
          return { set: { facts: facts }, changes: [{ field: 'facts', old_value: before, new_value: v, note: label(k) + (v === null ? ' cleared.' : ' set by hand.') }] };
        }, 0).then(done, fail);
      });
    }
    host.querySelectorAll('[data-status]').forEach(function (b) {
      b.addEventListener('click', function () {
        var s = b.dataset.status;
        if (s === (ctx.row.status || 'active')) return;
        lock(true); msg.textContent = 'Saving…';
        attempt(function (row) {
          var word = function (x) { return (STATUS.filter(function (t) { return t[0] === x; })[0] || STATUS[0])[1]; };
          return { set: { status: s }, changes: [{ field: 'status', old_value: row.status || 'active', new_value: s, note: 'Status: ' + word(s) + '.' }] };
        }, 0).then(done, fail);
      });
    });
  }

  JP.devFacts = { html: html, wire: wire, stale: stale, completionEnd: completionEnd, FIELDS: FIELDS, STATUS: STATUS };
})(window);
