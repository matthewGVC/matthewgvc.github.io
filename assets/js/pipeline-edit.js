/* ============================================================
   NEW DEV BOARD: the pipeline's lines, changed in Asana from the board (0073), and a new one added.

     GVC_PIPE_EDIT.make(o) → E
       o: { see, me, call, esc, today, devOf(id) → the development's { href } when this person may open it, listing(gid) → is this line a listing's own task too? ('maybe' when that couldn't be read), rows() → the board's lines, devs() → its developments, { name, names (its streets too), town, market }, changed(row, fresh) the line as Asana has it now, redraw() }
     E.load()              → a promise: the switch and the last asks are read (nothing is drawn before it)
     E.buttons(lines)      → "Edit" for each line this person may change; on a development's own row, "Edit pipeline", and its house where it has two lines
     E.under(lines)        → the form of the one that is open, or where a line's change stands
     E.away()              the desktop app is quiet: the buttons are shut, and E.add() says why
     E.canAdd(), E.busyAdd()   may they add a line, now? is one on its way?
     E.add()               → "Add to the pipeline": its form, or how the last one went ('' when shut)
     E.wire(host)          one listener for all of it; host holds everything above

   For whoever may start a development in that market, while the desktop app's switch names it. While the desktop app is quiet the buttons stay, shut, and one line says why. The database checks and keeps the ask (ask_dev), the
   desktop app writes to Asana, and a row changes only once Asana has it. What is half typed is kept here. Under View as nothing is sent.
   ============================================================ */
(function (global) {
  'use strict';
  var DAY = 864e5;

  function make(o) {
    var D = global.GVC_DEV_EDIT, esc = o.esc, S = o.see, C = D.client(o.call, global.__stepPollMs), preview = !!(o.me && o.me.preview);
    var st = { sw: null, at: 0, asks: [], open: null, draft: {}, seen: {}, msg: {}, ok: {}, top: {}, year: {}, sure: false, busy: false, note: '' }, host = null;
    var age = function (iso) { var t = Date.parse(iso); return isNaN(t) ? Infinity : Date.now() - t; };
    var going = function (a) { return !!a && (a.status === 'waiting' || a.status === 'working'); };
    var locked = function (key) { var a = newest(key); return st.busy === key || going(a) && age(a.asked_at) < D.WAIT_MS; };   // one ask at a time for each line; one that never came back lets go after ten minutes
    var may = function (kind, market) { return !!market && S.can('startDev', market) && D.switchHas(st.sw, kind, market, st.at); };   // as it stood when it was read: the database refuses an ask once it is off
    var quiet = function (kind, market) { return !!market && !!global.GVC_ASANA_FIX && S.can('startDev', market) && D.switchAway(st.sw, kind, market, st.at); };   // switched on, and the desktop app had gone quiet when the board read it
    var shutNow = function () { return ['NJ', 'FL'].some(function (m) { return quiet('newline', m) || quiet('line', m); }); };
    var keyOf = function (a) { return a.kind === 'line' ? String(a.task_gid) : 'add'; };
    var newest = function (key) { return st.asks.filter(function (a) { return keyOf(a) === key; })[0] || null; };
    var rowOf = function (gid) { return o.rows().filter(function (r) { return String(r.asana_gid) === String(gid); })[0] || null; };
    var facts = function (r) { return { section: String(r.section || '').trim(), est: r.est_listing ? String(r.est_listing).slice(0, 10) : null, units: r.units === null || r.units === undefined ? null : +r.units }; };
    var words = function (x) { return [x.section, x.units ? x.units + (x.units === 1 ? ' home' : ' homes') : '', x.est ? 'est. listing ' + global.GVC_WORDS.date(x.est, { year: true }) : ''].filter(Boolean).join(', '); };
    var same = function (a, b) { return String(a === undefined || a === null ? '' : a).trim().toLowerCase() === String(b === undefined || b === null ? '' : b).trim().toLowerCase(); };
    var states = function () { return ['NJ', 'FL'].filter(function (m) { return may('newline', m); }); };
    var mayLine = function (r) { return !r.gone_at && (may('line', r.state) || quiet('line', r.state)); };
    // what became of an ask is said, and an open form stays, with the switch off too
    var known = function (r) { return !r.gone_at && !!r.state && S.can('startDev', r.state); };
    var formStates = function () { var on = states(); return on.length ? on : ['NJ', 'FL'].filter(function (m) { return S.can('startDev', m); }); };
    var shutIn = function () { return st.busy && st.busy === st.open ? ' disabled' : ''; };   // while it is being sent, what is typed is what was sent

    function say(html, role) { return '<p class="pe-say"' + (role ? ' role="' + role + '" tabindex="-1"' : '') + '>' + html + '</p>'; }
    /* the way to a line: to where it is on this page, else to the page of the development it sits with. '' when it has neither */
    function way(gid, name) {
      if (global.document.getElementById('line-' + gid)) return '<a href="#line-' + esc(gid) + '">' + esc(name) + '</a>';
      var r = rowOf(gid), d = r && r.dev_project_id && o.devOf ? o.devOf(r.dev_project_id) : null;
      return d ? '<a href="../' + esc(d.href) + '">' + esc(name) + '</a>' : '';
    }
    /* the line that may be this one already, with a way to it */
    function like(a) {
      var x = a.result && a.result.like; if (!x || !/^\d+$/.test(x.gid)) return '';
      return ' ' + (way(x.gid, x.name) || '<a href="' + esc(D.taskLink(x.gid)) + '" target="_blank" rel="noopener">Open ' + esc(x.name) + ' in Asana</a>');
    }
    /* a new line that failed after another was asked for: still said, until that name is asked for again */
    function older() {
      var l = st.asks.filter(function (a) { return a.kind === 'newline'; });
      return l.filter(function (a, i) { return i > 0 && a.status === 'failed' && age(a.done_at || a.asked_at) < DAY && !l.slice(0, i).some(function (b) { return D.sameName(a.label, b.label); }); })
        .map(function (a) { return say('<span class="pe-bad">' + esc(a.label) + '. ' + esc(D.failed(a.kind, a.error)) + '</span>' + like(a)); }).join('');
    }
    function standing(key) { return now(key) + (key === 'add' ? older() : ''); }
    function now(key) {
      var a = newest(key);
      if (st.msg[key]) return say('<span class="pe-bad">' + st.msg[key] + '</span>', 'alert');
      if (going(a)) return say(age(a.asked_at) > D.WAIT_MS ? 'This is taking longer than it should. Check Asana.' : 'Going to Asana', 'status');
      if (st.ok[key]) return say(st.ok[key], 'status');
      if (a && a.status === 'failed' && age(a.done_at || a.asked_at) < DAY) return say('<span class="pe-bad">' + (key === 'add' ? esc(a.label) + '. ' : '') + esc(D.failed(a.kind, a.error)) + '</span>' + like(a), 'status');
      return '';
    }
    function field(id, label, html) { return '<label class="pe-f"><span class="lbl">' + label + '</span>' + html.replace(/^<X( sel)?/, function (m, sel) { return '<' + (sel ? 'select' : 'input') + ' id="' + id + '" class="inp"' + shutIn(); }) + '</label>'; }
    function sections(now, first) {
      var l = D.SECTIONS.slice(); if (now && !l.some(function (x) { return same(x, now); })) l.unshift(now);
      return (first ? '<option value="">Choose</option>' : '') + l.map(function (x) { return '<option value="' + esc(x) + '"' + (same(x, now) ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('');
    }
    function acts(go) { return '<div class="pe-acts"><button class="b sm primary" type="submit" id="peGo"' + (st.busy || preview ? ' disabled' : '') + '>' + go + '</button><button class="b sm" type="button" data-pe-no>Cancel</button>' + (preview ? '<span class="soft">Preview only</span>' : '') + '</div>'; }

    function name(r, many) { return many && r.lot ? 'House ' + r.lot : ''; }
    function buttons(lines) {
      var many = (lines || []).length > 1;   // counted before those that can't be edited are left out, so the one that can still says which house it is
      return (lines || []).filter(mayLine).map(function (r) {
        var n = name(r, many), key = String(r.asana_gid);
        return '<button class="pe-btn" type="button" data-pe="' + esc(key) + '" aria-expanded="' + (st.open === key) + '"' + (quiet('line', r.state) ? ' disabled aria-describedby="peAway"' : locked(key) ? ' disabled' : '') + '>Edit' + (r.dev_project_id ? ' pipeline' : '') + (n ? ', ' + esc(n) : '') + '<span class="sr">: ' + esc(r.name) + ' in the pipeline list</span></button>';
      }).join('');
    }
    /* the list shows a line's own dates in Asana before this one (dev-pipeline.js windowWords): said here, or a new date would seem not to take */
    function shownFirst(r) { var w = r.listing_date || r.window_start || r.window_end ? global.GVC_PIPELINE.windowWords(r, o.today) : ''; return w ? '<p class="soft" id="peFirst">Its other dates in Asana come first on the list: ' + esc(w) + '.</p>' : ''; }
    function under(lines) {
      return (lines || []).filter(known).map(function (r) {
        var key = String(r.asana_gid); if (st.open !== key) return standing(key);
        var d = st.draft[key] || (st.seen[key] = facts(r), st.draft[key] = facts(r));
        var leaves = d.section !== st.seen[key].section && /^(Closed|Graveyard)$/.test(d.section);
        return '<form class="pe-form" aria-label="' + esc(r.name) + ' in the pipeline list">' +
          field('peSection', 'Section', '<X sel>' + sections(d.section) + '</select>') + field('peEst', 'Est. listing date', '<X type="date" value="' + esc(D.dateOut(d.est)) + '">') +
          field('peUnits', 'Homes', '<X type="number" min="1" max="' + D.UNITS_MAX + '" inputmode="numeric" value="' + esc(d.units || '') + '">') +
          shownFirst(r) + acts(st.sure && leaves ? 'Yes, move it to ' + esc(d.section) : 'Save') + '<p class="soft" id="peAsk" tabindex="-1">' + esc(D.question('line', { section: st.sure && leaves ? d.section : '', dev: !!r.dev_project_id, listing: o.listing && o.listing(key) })) + '</p>' + standing(key) + '</form>';
      }).join('');
    }
    function canAdd() { return states().length > 0 || ['NJ', 'FL'].some(function (m) { return quiet('newline', m); }); }
    function busyAdd() { return locked('add') || !states().length; }
    function add() {
      var note = st.note ? '<div id="peNote">' + say(st.note, 'status') + '</div>' : '';
      var away = shutNow() ? '<p class="pe-say" id="peAway" tabindex="-1">' + esc(global.GVC_ASANA_FIX.awaySays('the pipeline')) + '</p>' : '';
      return away + note + addForm() + missed();   // what was missed comes last: the answer to Add it is the first thing said here
    }
    /* said at the top while its line isn't in sight, and once it has been, at the line alone */
    function inSight(key) { var x = host && host.querySelector(where(key) + ' .pe-say'); return !!x && !x.closest('details:not([open])'); }
    function missed() {
      return Object.keys(st.top).map(function (key) {
        var a = newest(key); if (!a || a.status !== 'failed' || st.open === key || inSight(key)) { delete st.top[key]; return ''; }
        return '<div class="pe-missed" data-missed="' + esc(key) + '">' + say('<span class="pe-bad">' + esc(a.label) + '. ' + esc(D.failed(a.kind, a.error)) + '</span>', 'status') + '</div>';
      }).join('');
    }
    function addForm() {
      if (!formStates().length) return '';
      if (st.open !== 'add') return standing('add');
      var d = st.draft.add = st.draft.add || {}, in2 = formStates(), names = { NJ: 'New Jersey', FL: 'Florida' }, towns = [];
      o.rows().forEach(function (r) { if (r.town && r.state === (d.state || in2[0]) && towns.indexOf(r.town) === -1) towns.push(r.town); });
      return '<form class="card pe-form" id="peAdd" data-collapse="off" aria-label="Add to the pipeline"><h3>Add to the pipeline</h3>' + field('peName', 'Name', '<X type="text" maxlength="' + D.NAME_MAX + '" autocomplete="off" value="' + esc(d.name || '') + '">') +
        (in2.length > 1 ? field('peState', 'State', '<X sel><option value="">Choose</option>' + in2.map(function (m) { return '<option value="' + m + '"' + (m === d.state ? ' selected' : '') + '>' + names[m] + '</option>'; }).join('') + '</select>') : '') +
        field('peTown', 'Town, if known', '<X type="text" maxlength="80" autocomplete="off" list="peTowns" value="' + esc(d.town || '') + '">') + '<datalist id="peTowns">' + towns.sort().map(function (t) { return '<option value="' + esc(t) + '">'; }).join('') + '</datalist>' +
        field('peSection', 'Section', '<X sel>' + sections(d.section, true) + '</select>') + field('peUnits', 'Homes, if known', '<X type="number" min="1" max="' + D.UNITS_MAX + '" inputmode="numeric" value="' + esc(d.units || '') + '">') +
        field('peEst', 'Est. listing date, if known', '<X type="date" value="' + esc(D.dateOut(d.est)) + '">') + acts('Add it') + '<p class="soft">' + esc(D.question('newline')) + '</p>' + standing('add') + '</form>';
    }

    /* ---------- asked, and followed ---------- */
    function where(key) { return key === 'add' ? '#ndAddHost' : '[data-pe-of~="' + CSS.escape(key) + '"]'; }
    /* may an answer that comes later take the focus? Asked before the board is drawn again, which drops it: only when nobody is anywhere else */
    function free() { var on = global.document.activeElement; return !on || on === global.document.body || on.matches('.pe-say'); }
    /* on from what was said about it; its group is opened, so it is in sight */
    function land(key, ok) {
      var x = host && host.querySelector(where(key) + ' [role="alert"],' + where(key) + ' [role="status"]'), shut = x && x.closest('details');
      if (shut) shut.open = true;
      if (x && ok) x.focus({ preventScroll: true });
    }
    /* the reply to the button just pressed: also while they are still in its form */
    function still(key) { return free() || st.open === key && global.document.activeElement.matches('.pe-form *'); }
    function to(sel) { var x = host && host.querySelector(sel); if (!x || x.disabled) x = host && host.querySelector('#peAway') || x; if (x) x.focus(); }   // shut meanwhile, or gone: on from why
    function unasked(key) { var y = key && st.year[key]; if (y && y.key) { y.key = null; delete st.msg[key]; } }   // "Is the year right?" goes with its buttons, and is asked again
    function settled(a) {
      var key = keyOf(a), r = a.result || {}, line = rowOf(key), ok = free();
      st.asks = st.asks.map(function (x) { return x.id === a.id ? a : x; });
      if (a.kind === 'line' && st.asks.some(function (x) { return x !== a && keyOf(x) === key && x.status === 'done' && Date.parse(x.done_at) > Date.parse(a.done_at); })) return o.redraw();   // a later save of this line came back first: it stands
      if (a.kind === 'line') {
        if (line && r.section !== undefined) o.changed(Object.assign(line, { section: r.section, est_listing: r.est || null, units: r.units || null, touched_at: new Date().toISOString() }));
        if (a.status === 'done') { st.ok[key] = 'Saved in Asana: ' + esc(words(r)) + '.'; if (st.open !== key) delete st.draft[key]; }
        else delete st.ok[key];
        if (a.status === 'failed' && r.section !== undefined && line) {   // Asana was read: what is typed is measured from what it has
          var was = st.draft[key], from = st.seen[key], has = facts(line), newer = a.error === D.SAY.changed;
          // what was typed stays, whenever it was typed; a box nobody touched has what this save asked for, or what Asana has
          var typed = was || (newer ? st.draft[key] = {} : null);
          if (typed) Object.keys(has).forEach(function (k) { if (!was || !from || same(was[k], from[k])) typed[k] = newer && k in a.value ? a.value[k] : has[k]; });
          st.seen[key] = has;
          if (a.error === D.SAY.changed) st.msg[key] = 'Not saved: Asana has something newer, ' + esc(words(r)) + '. Save again to use yours.'; if (a.error === D.SAY.changed && !st.open && was) st.open = key;
        }
      } else if (a.status === 'done') {
        var v = a.value;
        // one that was there already shows what Asana has, not what was asked for this time
        var has = r.found ? r : v; if (!rowOf(r.gid) && has.section) o.changed({ asana_gid: String(r.gid), name: a.label, section: has.section, town: r.found || r.townLeftOut ? null : v.town || null, state: a.market, units: has.units || null, est_listing: has.est || null, done: false, touched_at: new Date().toISOString(), read_at: null, dev_project_id: null, lot: null, gone_at: null }, true);
        st.ok.add = (r.found ? 'It was in Asana already, from the last try: ' : 'Added in Asana: ') + (rowOf(r.gid) ? '<a href="#line-' + esc(r.gid) + '">' + esc(a.label) + '</a>.' : esc(a.label) + '.') + (r.townLeftOut ? ' Asana\'s town list has no ' + esc(r.townLeftOut) + ', so its town is blank there.' : ''); if (st.open !== 'add') delete st.draft.add;
      } else delete st.ok.add;
      o.redraw();
      // moved to Closed or Graveyard, its row has left the board: the answer is said at the top
      if (a.kind === 'line' && !host.querySelector(where(key) + ' .pe-say')) { st.note = esc(a.label) + '. ' + (st.ok[key] || esc(D.failed(a.kind, a.error))); o.redraw(); var n = host.querySelector('#peNote .pe-say'); if (n && ok) n.focus(); return; }
      land(key, ok);
    }
    /* past ten minutes it says to check Asana, and a slower look goes on for a day, so what became of it is said on a page left open */
    function follow(a, slow) { C.wait(a, function () { return true; }, slow).then(function (b) { if (b) return settled(b); if (!slow) { o.redraw(); follow(a, true); } }); }
    function send(key, kind, value, seen) {
      if (st.busy || preview) return;
      var bad = D.problem(kind, value, o.today), d = st.draft[key]; delete st.top[key];
      if (!bad) bad = global.GVC_DEV_START.yearFirst(st.year[key] = st.year[key] || {}, 'devEst', [['Est. listing date', value.est]], o.today, kind === 'newline' ? 'Add it' : st.sure ? 'Yes' : 'Save');
      delete st.msg[key]; delete st.ok[key]; st.note = '';
      if (bad && d && d.est === D.PART) d.est = (st.seen[key] || {}).est || null;   // the box is drawn with the date it had, never blank
      if (bad) { st.msg[key] = esc(bad); o.redraw(); return land(key, true); }
      st.busy = key; o.redraw();
      C.ask(kind, null, kind === 'line' ? key : null, value, seen).then(function (a) { var ok = still(key); st.busy = false; if (st.open === key) { st.open = null; st.sure = false; } st.asks.unshift(a); o.redraw(); land(key, ok); follow(a); },
        function (e) { var ok = still(key); st.busy = false; st.msg[key] = esc(D.said(e)); o.redraw(); land(key, ok); });
    }
    function saveLine(key) {
      var d = st.draft[key], was = st.seen[key], v = {}, seen = {};
      ['section', 'est', 'units'].forEach(function (k) { if (!same(d[k], was[k])) { v[k] = d[k]; seen[k] = was[k]; } });
      if (!Object.keys(v).length) { st.msg[key] = 'Nothing has changed.'; o.redraw(); return land(key, true); }
      if (/^(Closed|Graveyard)$/.test(v.section || '') && !st.sure) { st.sure = true; o.redraw(); return to('#peAsk'); }   // the question, not its Yes: a held Enter never answers it
      send(key, 'line', v, seen);
    }
    function saveNew() {
      var d = st.draft.add, in2 = formStates(), v = { name: D.tidy(d.name), state: d.state || (in2.length === 1 ? in2[0] : ''), section: d.section || '' };
      if (D.tidy(d.town)) v.town = D.tidy(d.town); if (d.units !== null && d.units !== undefined) v.units = d.units; if (d.est) v.est = d.est;
      var twin = o.rows().filter(function (r) { return !r.gone_at && r.state === v.state && D.sameName(global.GVC_WORDS.named(r.name), global.GVC_WORDS.named(v.name)) && D.near(r.name, v.name, r.town, v.town); })[0];   // the same street in two towns is two places
      var alike = twin ? null : o.rows().filter(function (r) { return !r.gone_at && (!r.state || r.state === v.state) && D.near(r.name, v.name, r.town, v.town); })[0];
      twin = twin || alike;
      // a development here already, with no line of its own, is the same place too
      var dev = twin ? null : (o.devs ? o.devs() : []).filter(function (x) { return x.market === v.state && x.names.some(function (n) { return n && D.near(n, v.name, x.town, v.town); }); })[0];
      if (dev) { st.msg.add = esc(dev.name) + ' is on New Dev already. If this is another place, give it a name of its own.'; o.redraw(); return land('add', true); }
      if (twin) { var on = global.document.getElementById('line-' + twin.asana_gid); st.msg.add = (way(twin.asana_gid, twin.name) || esc(twin.name)) + (alike ? ' may be this one already' : ' is in the pipeline already') + (on ? '' : ', under ' + esc(twin.section || 'its development')) + '.' + (alike ? ' If it is another place, ' + (twin.town && !D.tidy(d.town) ? 'add its town or ' : '') + 'give it a name of its own.' : ''); o.redraw(); return land('add', true); }
      send('add', 'newline', v, null);
    }
    function shut() { var key = st.open; unasked(key); st.open = null; st.sure = false; delete st.draft[key]; delete st.msg[key]; o.redraw(); to(key === 'add' ? '[data-pe-add]' : '[data-pe="' + CSS.escape(key) + '"]'); }

    function wire(h) {
      host = h;
      h.addEventListener('click', function (e) {
        var b = e.target.closest('[data-pe]'), key;
        if (b) {
          key = b.dataset.pe; if (st.open === key) return shut();
          var r = rowOf(key); if (!r) return;
          unasked(st.open); st.open = key; st.sure = false; delete st.msg[key]; delete st.ok[key];
          st.note = '';
          var was = st.draft[key], old = st.seen[key];   // one that was only looked at starts from the line as it is now
          if (!was || !old || ['section', 'est', 'units'].every(function (k) { return same(was[k], old[k]); })) { st.draft[key] = facts(r); st.seen[key] = facts(r); }
          o.redraw(); return to('#peSection');
        }
        if (e.target.closest('[data-pe-add]')) { if (st.open === 'add') return shut(); unasked(st.open); st.open = 'add'; st.draft.add = st.draft.add || {}; delete st.msg.add; delete st.ok.add; o.redraw(); return to('#peName'); }
        if (e.target.closest('[data-pe-no]')) shut();
      });
      var keep = function (e) {
        var k = { peSection: 'section', peEst: 'est', peUnits: 'units', peName: 'name', peState: 'state', peTown: 'town' }[e.target.id], d = st.draft[st.open], v = e.target.value; if (!k || !d) return;
        var old = h.querySelector('.pe-form [role="alert"]'); if (old) { delete st.msg[st.open]; old.remove(); if (st.year[st.open]) st.year[st.open].key = null; }   // it was about what stood there before; a year's question takes its yes with it
        d[k] = k === 'units' ? (e.target.validity.badInput ? NaN : v === '' ? null : +v) : k === 'est' ? D.dateIn(e.target) || null : v;
        if (e.type === 'change' && (k === 'section' && st.sure || k === 'state')) { st.sure = false; o.redraw(); to('#' + e.target.id); }
      };
      h.addEventListener('input', keep); h.addEventListener('change', keep); h.addEventListener('keyup', function (e) { if (D.emptied(e)) keep(e); });
      // one said at the top is said once: its group opened, its line says it
      h.addEventListener('toggle', function (e) { if (!e.target.open) return; Object.keys(st.top).forEach(function (key) { if (!e.target.querySelector(where(key) + ' .pe-say')) return; delete st.top[key]; var m = h.querySelector('[data-missed="' + CSS.escape(key) + '"]'); if (m) m.remove(); }); }, true);
      h.addEventListener('submit', function (e) { if (!e.target.closest('.pe-form')) return; e.preventDefault(); if (st.open === 'add') saveNew(); else if (st.open) saveLine(st.open); });
    }
    function load(tries) {
      var since = encodeURIComponent(new Date(Date.now() - DAY).toISOString());   // by when it ended too: one that waited while the app was off is said when it fails
      return Promise.all([C.sw(), o.call('/rest/v1/dev_asks?kind=in.(line,newline)&or=(asked_at.gte.' + since + ',done_at.gte.' + since + ',status.in.(waiting,working))&select=*&order=asked_at.desc&limit=100')]).then(function (r) {
        st.sw = r[0]; st.at = Date.now(); st.asks = r[1] || [];
        st.asks.filter(going).forEach(function (a) { follow(a, !(age(a.asked_at) < D.WAIT_MS)); });
        o.redraw();
        // a save that failed while this page was shut is said at the top when its line isn't in sight: a phone's other tab, a shut group, Closed or Graveyard
        st.asks.forEach(function (a) {
          if (a.kind !== 'line' || newest(keyOf(a)) !== a || a.status !== 'failed' || !(age(a.done_at || a.asked_at) < DAY) || !S.can('startDev', a.market)) return;
          if (!inSight(keyOf(a))) st.top[keyOf(a)] = true;
        });
        if (Object.keys(st.top).length) o.redraw();
      }, function () { if ((tries || 0) < 20) setTimeout(function () { load((tries || 0) + 1); }, global.__stepPollMs || 15000); });   // unreadable: nothing to press; tried again for five minutes
    }
    return { load: load, buttons: buttons, under: under, canAdd: canAdd, busyAdd: busyAdd, away: shutNow, add: add, isOpen: function () { return st.open; }, wire: wire };
  }
  global.GVC_PIPE_EDIT = { make: make };
})(window);
