/* ============================================================
   JOB PAGE: a development's own facts, the Development facts card (new-dev plan, A7). Host id #devFactsHost
   (#factsHost is a listing's Facts card).

     GVC_JP.devFacts.card(ctx, who)   → a development's Facts card: a few facts in two columns, then "All facts and milestones" (this card and
                                        dev.js's), and for the owner "Add a fact". who: { street, town, days: [[name, day]] }
     GVC_JP.devFacts.inner(ctx)       → what that opens, in its hosts #devFactsHost and #msHost; a development that is one house has it in its house's Facts card
     GVC_JP.devFacts.html(ctx)        → the card (an agent reads the facts that are set, without who entered each; '' for the shared sign-in)
     GVC_JP.devFacts.wire(host, ctx)  → the owner's in-place edits and the status control
     GVC_JP.devFacts.projectOf(link)  → { gid } from a pasted Asana project link, or { say } why it isn't one
     GVC_JP.devFacts.stale(facts, today) → why the facts may be out of date, or ''

   ctx: { row, canEdit, slim, W, esc, me?, loading?, currentRow?() } as the other cards. Each fact shows where it
   came from ("From the fact sheet, checked May 8", "Set by James Huber on 5 January"); a note says when the facts may be out of date (the
   completion (GVC_WS.devJob's: the fact, else the date Asana has open, marked From Asana) has passed, or they were last checked over 90 days ago). Diligence sits on one line. The owner,
   an admin and an ops manager in their own markets (can('editDevFacts')) edit a fact in place (save_dev_fact, 0076: one fact, refused if it changed
   since they opened it); the owner sets the status: Active, Paused,
   Finished (save_job status). Two rows are the owner's alone (R12): What it is (House or Building, facts.kind) and Asana project, a box for
   the project's link: Matt's desktop app asks Asana what it is called, and link_dev_project (0054) links it, never one another
   development has. A version conflict reloads the row and tries once more. No price, ever.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var FIELDS = [['town', 'Town'], ['units', 'Units'], ['completion', 'Completion'], ['developer', 'Developer'], ['architect', 'Architect'],
    ['builder', 'Builder'], ['interiors', 'Interiors'], ['size', 'Size'], ['website', 'Website']];
  var STATUS = [['active', 'Active'], ['dormant', 'Paused'], ['finished', 'Finished']];
  var FROM = { 'Fact sheet': 'From the fact sheet', SSDG: 'From the South Street folders', Matt: 'Set by Matt' };
  var STALE_DAYS = 90;
  var KINDS = [['sfh', 'House'], ['multi', 'Building']];
  var LINK = { none: 'Asana has no project with that link, or doesn’t show it to this account.', archived: 'That project is archived in Asana.', ours: 'That is one of the team’s own lists, not a development’s project.',
    away: 'Asana couldn’t be reached. Try again in a few minutes.', app: 'This can only be checked on your own computer, with the desktop app running.' };
  var SAID = { changed: null, 'bad value': 'That can’t be saved as it is. Check it and try again.', 'not allowed': 'Only the owner, admins and ops managers in their own markets can change this.', 'not this': 'This development isn’t here any more. Load the page again.' };
  function mayFact(ctx) { return !!ctx.canEdit || !ctx.slim && !!(ctx.see && ctx.row && ctx.see.can('editDevFacts', ctx.row.market)); }
  var failed = null;    // { id, text } why its status or what it is couldn't be saved: said until the next press
  var TOWN_NOTE = 'Its homes are matched by street and town, so spell the town the way Elliman and Asana do.';
  var WAIT_MS = 30000;  // a save with no answer by then says so; saving again is safe (save_dev_fact gives the row back when it is so already)
  var UNHEARD = 'No answer came back, so it may not have saved. Save again to make sure.';
  var editing = null;   // { key, value, msg } while the owner edits one fact; for the Asana link also { gid, name } once Asana has said what it is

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
  function realDay(s) { var x = new Date(s + 'T12:00:00Z'); return !isNaN(x) && x.toISOString().slice(0, 10) === s; }
  /* "31 February 2027", "February 31, 2027", "2/31/2027": a whole date that doesn't exist. Words ("Spring 2027", "Q4 2027") are fine */
  var MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function noSuchDay(s) {
    var m, y, mo, d;
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) { y = m[1]; mo = m[2]; d = m[3]; }
    else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) { y = m[3]; mo = m[1]; d = m[2]; }
    else if ((m = /^(?:([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?|(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?),?\s+(\d{4})$/i.exec(s))) { y = m[5]; mo = MONTHS.indexOf((m[1] || m[4]).slice(0, 3).toLowerCase()) + 1; d = m[2] || m[3]; if (!mo) return false; }
    else return false;
    return !realDay(y + '-' + ('0' + mo).slice(-2) + '-' + ('0' + d).slice(-2));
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
    return (s.by ? 'Set by ' + s.by : FROM[s.from] || 'From ' + s.from) + (on ? (s.from === 'Matt' ? ' on ' : ', checked ') + W.fmtDay(on) : '');
  }
  function valueHtml(ctx, k, v) {
    var esc = ctx.esc;
    if (k === 'website' && /^https:\/\/[^\s"'<>]+$/.test(String(v))) return '<a href="' + esc(v) + '" target="_blank" rel="noopener" data-raw>' + esc(String(v).replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '')) + '</a>';
    return '<span data-raw>' + esc(v) + '</span>';
  }

  function projectOf(link) {
    var s = String(link || '').trim(), m;
    if (/^https:\/\/app\.asana\.com\/(0\/\d+\/\d+|1\/\d+\/(project\/\d+\/)?task\/)/.test(s)) return { say: 'That is the link to a task. Open the project itself in Asana and copy its link.' };
    m = /^https:\/\/app\.asana\.com\/(?:0|1\/\d+\/project)\/(\d{2,30})(?:[/?#]|$)/.exec(s);
    return m ? { gid: m[1] } : { say: 'Paste the project’s link from Asana. It starts https://app.asana.com/' };
  }
  /* the owner's two rows */
  function ownRows(ctx) {
    var esc = ctx.esc, r = ctx.row, kind = (r.facts || {}).kind, src = kind ? sourceLine(ctx, 'kind') : '', on = editing && editing.key === 'asana' ? editing : null, gid = /^\d+$/.test(String(r.asana_project_gid || '')) ? String(r.asana_project_gid) : '';
    return '<li data-fact="kind"' + (kind ? '' : ' class="unset"') + '><span class="df-k" id="dfKindL">What it is</span><div class="df-v"><div class="seg" role="group" aria-labelledby="dfKindL">' + KINDS.map(function (k) {
      return '<button type="button" data-kind="' + k[0] + '" aria-pressed="' + (kind === k[0]) + '">' + k[1] + '</button>';
    }).join('') + '</div>' + (src ? '<small>' + esc(src) + '</small>' : '') + '</div></li>' +
      '<li data-fact="asana"' + (gid ? '' : ' class="unset"') + '>' + (!on ? '<span class="df-k">Asana project</span><div class="df-v">' + (gid ? '<a href="https://app.asana.com/0/' + gid + '" target="_blank" rel="noopener">Linked</a>' : '<span class="soft">Not linked</span>') +
          '</div><button class="b sm" type="button" id="dfLink" aria-label="' + (gid ? 'Change' : 'Link') + ' its Asana project">' + (gid ? 'Change' : 'Link') + '</button>'
        : on.gid ? '<span class="df-k">Asana project</span><div class="df-v" id="dfAsk" tabindex="-1">Asana calls it “<span data-raw>' + esc(on.name) + '</span>”.</div><span class="df-edit"><button class="b primary sm" type="button" id="dfLinkYes">Link it</button><button class="b sm" type="button" id="dfLinkNo">Cancel</button></span>'
        : '<label for="dfUrl">Asana project</label><span class="df-edit"><input class="inp" id="dfUrl" type="url" placeholder="https://app.asana.com/…" value="' + esc(on.value) + '"><button class="b primary sm" type="button" id="dfCheck">Check</button><button class="b sm" type="button" id="dfLinkNo">Cancel</button></span>') + '</li>';
  }

  function html(ctx) {
    if (ctx.shared) return '';
    var esc = ctx.esc;
    if (ctx.loading || !ctx.row) return '<div class="card" id="devFactsCard" data-collapse="off"><div class="card-h"><div><h2>Development facts</h2></div></div><div id="devFactsSkel"></div></div>';
    var r = ctx.row, f = r.facts || {}, W = ctx.W, job = W.devJob(r, W.today()), note = stale(Object.assign({}, f, { completion: job.completionOn }), W.today());
    var status = r.status || 'active';
    // the completion is the job's (workspace-data.js devJob): the fact, else the date Asana has open; an edit still starts from the fact
    // and with no unit count typed or on a fact sheet, the one the card's own line and the Units card go by (overview.units)
    var counted = (global.GVC_DEVMS.unitsNow(r) || {}).total || null, noUnits = f.units == null || f.units === '';
    var shownOf = function (k) { return k === 'completion' ? job.completion : k === 'units' && noUnits ? counted : f[k]; };
    var may = mayFact(ctx);
    var rows = FIELDS.filter(function (x) { return may || shownOf(x[0]) != null && shownOf(x[0]) !== ''; }).map(function (x) {
      var k = x[0], v = shownOf(k), has = v != null && v !== '', src = !has ? '' : k === 'completion' && job.completionFrom ? 'From ' + job.completionFrom : k === 'units' && noUnits ? 'Counted from its homes' : ctx.slim ? '' : sourceLine(ctx, k), act = '';
      if (may) {
        if (editing && editing.key === k) {
          return '<li data-fact="' + k + '"' + (has ? '' : ' class="unset"') + '><label for="dfIn">' + esc(x[1]) + '</label><span class="df-edit"><input class="inp" id="dfIn" ' + (k === 'units' ? 'type="number" min="1" step="1" inputmode="numeric"' : 'type="text"') +
            ' value="' + esc(editing.value) + '"' + (k === 'town' ? ' aria-describedby="dfNote"' : '') + '><button class="b primary sm" type="button" id="dfSave">Save</button><button class="b sm" type="button" id="dfCancel">Cancel</button></span>' +
            (k === 'town' ? '<small class="df-note" id="dfNote">' + esc(TOWN_NOTE) + '</small>' : '') + '</li>';
        }
        act = '<button class="b sm" type="button" data-edit="' + k + '" aria-label="Edit ' + esc(x[1]) + '">Edit</button>';
      }
      return '<li data-fact="' + k + '"' + (has ? '' : ' class="unset"') + '><span class="df-k">' + esc(x[1]) + '</span><div class="df-v">' + (has ? valueHtml(ctx, k, v) : '<span class="soft">Not set</span>') +
        (src ? '<small>' + esc(src) + '</small>' : '') + '</div>' + act + '</li>';
    }).join('') + (ctx.canEdit ? ownRows(ctx) : '');
    if (ctx.slim && !rows) return '';
    var dil = (ctx.slim ? [] : f.diligence || []).filter(Boolean);
    var house = r.market === 'NJ' && f.kind === 'sfh';
    return '<div class="card" id="devFactsCard" data-collapse="off"><div class="card-h"><div><h2>Development facts</h2>' +
      (house && dil.length ? '<p>From the South Street folders.</p>' : '') + '</div>' +
      (ctx.canEdit ? '<div class="seg" role="group" aria-label="Status" id="dfStatus">' + STATUS.map(function (s) {
        return '<button type="button" data-status="' + s[0] + '" aria-pressed="' + (status === s[0]) + '">' + esc(s[1]) + '</button>';
      }).join('') + '</div>' : ctx.slim ? '' : '<span class="chip pre">' + esc((STATUS.filter(function (s) { return s[0] === status; })[0] || STATUS[0])[1]) + '</span>') + '</div>' +
      (note ? '<p class="df-stale" id="dfStale">' + esc(note) + '</p>' : '') +
      '<p class="fmsg" id="dfMsg" role="alert">' + esc((editing && editing.msg) || (failed && failed.id === r.id && failed.text) || '') + '</p>' +
      (rows ? '<ul class="log df-list" id="dfList">' + rows + '</ul>' : '<p class="soft" id="dfNone">No facts yet.</p>') +
      (dil.length ? '<p class="df-dil" id="dfDil"><span class="df-k">Diligence</span> ' + esc(dil.join(', ')) + '</p>' : '') + '</div>';
  }

  function wire(host, ctx) {
    var W = ctx.W;
    if (ctx.slim) return;
    if (ctx.loading || !ctx.row) { if (global.GVC_SKEL) global.GVC_SKEL.show(host.querySelector('#devFactsSkel'), 'line', 5); return; }
    // the page may have been drawn again while a save or a check was out: then what came of it is drawn there
    var redraw = function () { if (!host.isConnected && JP.redraw) return JP.redraw(); host.innerHTML = html(ctx); wire(host, ctx); };
    var msg = host.querySelector('#dfMsg');
    var lock = function (on) { host.querySelectorAll('#devFactsCard button,#devFactsCard input').forEach(function (b) { b.disabled = on; }); };
    var fail = function (e) { if (editing) editing.msg = e.message; else failed = { id: ctx.row.id, text: e.message }; if (!host.isConnected && JP.redraw) return JP.redraw(); if (msg) msg.textContent = e.message; lock(false); };
    // one change on top of the freshest row; a version conflict reloads (JP.save does) and tries once more
    function attempt(make, tries) {
      var row = (ctx.currentRow && ctx.currentRow()) || ctx.row, m = make(row);
      return JP.save('dev_projects', row, m.set, m.changes).catch(function (e) {
        if (e && e.conflict && !tries) return attempt(make, 1);
        throw e;
      });
    }
    function done() { editing = null; failed = null; return JP.reload ? JP.reload() : null; }
    /* what is half typed stays: another button is refused until it is saved or cancelled */
    function typing() { return !!editing && editing.value !== (editing.was == null ? '' : String(editing.was)); }
    function first() { msg.textContent = 'Save or cancel what you are typing first.'; var i = host.querySelector('#dfIn,#dfUrl'); if (i) i.focus(); }
    function back(k) { var e = global.document.querySelector('#devFactsCard [data-edit="' + k + '"]'); if (e) e.focus(); }

    host.querySelectorAll('[data-edit]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (typing()) return first();
        var k = b.dataset.edit, v = (ctx.row.facts || {})[k];
        failed = null; editing = { key: k, value: v == null ? '' : String(v), was: v == null ? null : v, msg: '' }; redraw();
        var i = host.querySelector('#dfIn'); if (i) i.focus();
      });
    });
    var inp = host.querySelector('#dfIn');
    if (inp && editing) {
      inp.addEventListener('input', function () { editing.value = inp.value; });
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.repeat) host.querySelector('#dfSave').click(); if (e.key === 'Escape') host.querySelector('#dfCancel').click(); });
      host.querySelector('#dfCancel').addEventListener('click', function () { var k = editing.key; editing = null; redraw(); back(k); });
      host.querySelector('#dfSave').addEventListener('click', function () {
        var k = editing.key, raw = inp.value.trim(), v = raw === '' ? null : raw;
        if (inp.validity && inp.validity.badInput) { msg.textContent = 'Units is a whole number, 1 or more.'; return; }   // "4-5" reads as empty: never saved as no units
        if (k === 'units' && v !== null) {
          if (!/^\d+$/.test(raw) || +raw < 1) { msg.textContent = 'Units is a whole number, 1 or more.'; return; }
          v = +raw;
        }
        if (k === 'website' && v !== null && !/^https:\/\/[^\s"'<>]+$/.test(v)) { msg.textContent = 'A website starts with https://'; return; }
        if (k === 'completion' && noSuchDay(raw)) { msg.textContent = 'That day doesn’t exist. Check it and try again.'; return; }
        lock(true); msg.textContent = 'Saving…';
        var mine = editing, timer = null;
        var wait = new Promise(function (_, no) { timer = setTimeout(function () { no(new Error(UNHEARD)); }, JP.devFacts.WAIT_MS); });
        var save = global.GVC_PROPS.call('/rest/v1/rpc/save_dev_fact', { method: 'POST', body: JSON.stringify({ p_id: ctx.row.id, p_key: k, p_value: v, p_seen: mine.was }) });
        Promise.race([save, wait]).then(function (r) { clearTimeout(timer); return r; }, function (e) { clearTimeout(timer); throw e; }).then(function () {
          return Promise.resolve(done()).then(function () { var on = global.document.activeElement; if (!on || on === global.document.body) back(k); });   // the button pressed is gone: a keyboard goes on from this fact's Edit
        }, function (e) {
          var hit = Object.keys(SAID).filter(function (x) { return String((e && e.message) || '').indexOf(x) !== -1; })[0];
          if (hit !== 'changed') return fail(hit ? new Error(SAID[hit]) : e && (e.signIn || e.unsent && e.reach) ? e
            : new Error(e && e.status === 401 ? global.GVC_WORDS.ranOut('Not saved') : e && (e.unsent || e.status && e.status < 500) ? 'That couldn’t be saved. Try again in a minute.' : UNHEARD));   // never the database's own words
          // somebody was there first: what they put is shown, what was typed stays, and saving again is the person's own choice
          return Promise.resolve(JP.reload ? JP.reload() : null).catch(function () {}).then(function () {
            var now = (((ctx.currentRow && ctx.currentRow()) || ctx.row).facts || {})[k];
            now = now == null ? null : now;
            if (now === mine.was) return fail(new Error('Someone changed this a moment ago, and what it is now couldn’t be read. Load the page again before you save.'));
            mine.was = now;
            fail(new Error('Someone changed this a moment ago. It is now ' + (now == null || now === '' ? 'blank' : '“' + now + '”') + '. Save again to use yours.'));
          });
        });
      });
    }
    host.querySelectorAll('[data-kind]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.dataset.kind;
        if (k === (ctx.row.facts || {}).kind) return;
        if (typing()) return first();
        if (k === 'multi' && (ctx.row.house_listing_id || W.homesOf(ctx.row))) { msg.textContent = 'A house listing belongs to this development, so it stays a house.'; return; }
        lock(true); msg.textContent = 'Saving…';
        attempt(function (row) {
          var facts = JP.clone(row.facts || {}), before = facts.kind == null ? null : facts.kind;
          facts.kind = k; facts.sources = facts.sources || {}; facts.sources.kind = { from: 'Matt', on: W.today() };
          return { set: { facts: facts }, changes: [{ field: 'facts', old_value: before, new_value: k, note: 'What it is: ' + b.textContent + '.' }] };
        }, 0).then(done, fail);
      });
    });
    var on = function (id, fn) { var e = host.querySelector(id); if (e) e.addEventListener('click', fn); };
    var draw = function (id) { redraw(); var e = global.document.querySelector('#devFactsCard ' + id); if (e) e.focus(); };
    on('#dfLink', function () { if (typing()) return first(); failed = null; editing = { key: 'asana', value: '', msg: '' }; draw('#dfUrl'); });
    on('#dfLinkNo', function () { editing = null; draw('#dfLink'); });
    var url = host.querySelector('#dfUrl');
    if (url) url.addEventListener('input', function () { editing.value = url.value; });
    if (url) url.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.repeat) host.querySelector('#dfCheck').click(); if (e.key === 'Escape') host.querySelector('#dfLinkNo').click(); });
    on('#dfCheck', function () {
      var p = projectOf(url.value), mine = editing; mine.value = url.value;
      if (p.say) { msg.textContent = p.say; return; }
      lock(true); msg.textContent = 'Checking…';
      global.GVC_SHELL.helper('POST', '/asana/project', { gid: p.gid }).then(function (a) { return a && (a.ok === true || a.why) ? a : { why: 'app' }; }, function () { return { why: 'app' }; }).then(function (a) {
        if (editing !== mine) return;
        if (!a.ok) { mine.msg = LINK[a.why] || LINK.app; draw('#dfUrl'); return; }
        mine.msg = ''; mine.gid = p.gid; mine.name = String(a.name || '').replace(/^[^A-Za-z0-9]+/, ''); draw('#dfAsk');   // what it is called, not its button: a held Enter links nothing
      });
    });
    on('#dfLinkYes', function () {
      var gid = editing.gid;
      lock(true); msg.textContent = 'Saving…';
      (function go(tries) {
        var row = (ctx.currentRow && ctx.currentRow()) || ctx.row;
        return global.GVC_PROPS.call('/rest/v1/rpc/link_dev_project', { method: 'POST', body: JSON.stringify({ p_id: row.id, p_version: row.version, p_gid: gid }) }).catch(function (e) {
          var m = String((e && e.message) || ''), t = /taken: (.+)/.exec(m);
          if (/conflict/.test(m) && !tries) return Promise.resolve(JP.reload ? JP.reload() : null).then(function () { return go(1); });
          if (e && (e.signIn || e.unsent && e.reach || /^Couldn't reach sign-in/.test(m))) throw e;   // stopped before anything was sent: signed out, offline
          if (e && e.status === 401) throw new Error(global.GVC_WORDS.ranOut('Not linked'));
          throw new Error(t ? 'That project already belongs to ' + t[1] + '.' : /team list/.test(m) ? LINK.ours : /not allowed/.test(m) ? 'Only the owner can link a project.' : /conflict/.test(m) ? 'This development changed a moment ago. Try again.' : e && (e.unsent || e.status && e.status < 500) ? 'It couldn’t be linked. Try again in a minute.' : 'No answer came back, so it may have been linked. Load the page again to see.');
        });
      })(0).then(done, fail);
    });
    host.querySelectorAll('[data-status]').forEach(function (b) {
      b.addEventListener('click', function () {
        var s = b.dataset.status;
        if (s === (ctx.row.status || 'active')) return;
        if (typing()) return first();
        lock(true); msg.textContent = 'Saving…';
        attempt(function (row) {
          var word = function (x) { return (STATUS.filter(function (t) { return t[0] === x; })[0] || STATUS[0])[1]; };
          return { set: { status: s }, changes: [{ field: 'status', old_value: row.status || 'active', new_value: s, note: 'Status: ' + word(s) + '.' }] };
        }, 0).then(done, fail);
      });
    });
  }

  function inner(ctx) { var own = html(ctx); return (own ? '<div id="devFactsHost">' + own + '</div>' : '') + '<div id="msHost">' + JP.dev.html(ctx) + '</div>'; }
  function card(ctx, who) {
    var f = ctx.row.facts || {}, W = ctx.W, X = JP.facts, job = W.devJob(ctx.row, W.today()), u = (global.GVC_DEVMS.unitsNow(ctx.row) || {}).total || f.units;
    var rows = function (list) { return list.filter(function (x) { return x[1]; }).slice(0, 4).map(function (x) { return X.line(x[0], x[1]); }); };
    var street = who.street || (/^\s*\d/.test(ctx.row.label || '') ? ctx.row.label : '');   // a house is named by its street; with no street known, its town is called its town
    var sum = X.columns(rows([[street ? 'Address' : 'Town', [street, who.town].filter(Boolean).join(', ')], ['Units', u ? String(u) : ''], ['Completion', job.completion ? String(job.completion) : '']]),
      rows((ctx.shared ? [] : [['Developer', f.developer], ['Architect', f.architect]]).filter(function (x) { return x[1]; }).slice(0, 1).concat(who.days)));
    var all = inner(ctx);
    return '<div class="card" id="devCard" data-open><div class="card-h"><div><h2>Facts</h2></div></div>' + sum + X.ways({ want: !!editing, all: 'All facts and milestones', missing: X.blanksIn(all) }) + X.panel(all, !!editing, editing ? 'both' : '') + '</div>';
  }

  JP.devFacts = { card: card, inner: inner, projectOf: projectOf, html: html, wire: wire, stale: stale, noSuchDay: noSuchDay, completionEnd: completionEnd, WAIT_MS: WAIT_MS, FIELDS: FIELDS, STATUS: STATUS };
})(window);
