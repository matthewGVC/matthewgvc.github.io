/* ============================================================
   JOB PAGE: the Agents card (spec §2.3, S6, S7, D53).

     GVC_JP.agents.html(ctx)       → the card's HTML; the page keeps it shut behind the faces (fold 'agents')
     GVC_JP.agents.faces(ctx, plain) → the button at the top right of the page: round photos, names and roles; it opens the card
     GVC_JP.agents.show(ids)       → the same people as plain text and photos, for a development
     GVC_JP.agents.needs(ctx)      → is there something here a person must see (a list being changed, a send that failed)?
     GVC_JP.agents.wire(host, ctx) → its clicks

   Confirmed agents (core.agentIds, first = lead) with headshot and title.
   Before anyone confirms: Asana's suggestion (core.suggestedAgentIds, from
   the Point Person's initials) with Confirm and Change. Change lists the
   job market's agents with a search box, "Show everyone" for the rest;
   ↑ / ↓ reorder, × removes. Saving writes core.agentIds and
   core.agentsConfirmed = { from: the list saved, on, by } (stage 5: so Asana's Point Person, which the
   workspace now writes, agrees with `from` once read back and M11 stays quiet). Owner, admin and ops
   change agents (ctx.canAgents); the lead is the first. Under the card, one line from the newest
   asana_writes row for field agentIds (ctx.agentWrite): "Waiting to go to Asana", "Sent to Asana's
   Point Person <day>", or "Asana didn't take it: …" with Try again. The "Asana's Point Person now
   suggests" note is held while that write waits, failed, or landed under 5 minutes ago, and compares
   the people and the lead, not the order after the lead. In a market whose Asana has no Point Person field
   (GVC_MARKETS.pointPerson: New Jersey, Florida) nothing is sent, so neither the line nor that note is drawn.
   An id no longer on the roster shows as "Unknown agent (id)" with ×.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var ui = null;   // { list, base, saved, search, all, msg } while changing the list; base: the list it started from (the saved one, or Asana's suggestion); saved: what was saved then

  /* someone else saved the agents while this list was being changed: theirs, with what was added, taken off and put in a new order here. A lead chosen here stays first; a name that only moved up because the one before it was taken off wasn't chosen */
  function merged(mine, base, theirs) {
    var has = function (l, id) { return l.indexOf(id) !== -1; };
    var out = theirs.filter(function (id) { return has(mine, id) || !has(base, id); }).concat(mine.filter(function (id) { return !has(base, id) && !has(theirs, id); }));
    var stayed = base.filter(function (id) { return has(mine, id); }), now = mine.filter(function (id) { return has(base, id); });
    if (stayed.join() !== now.join()) { var next = mine.filter(function (id) { return has(out, id); }); out = out.map(function (id) { return has(mine, id) ? next.shift() : id; }); }
    if (mine.length && mine[0] !== stayed[0] && has(out, mine[0])) out = [mine[0]].concat(out.filter(function (id) { return id !== mine[0]; }));
    return out;
  }
  function catchUp(core) {
    var now = core.agentIds || [];
    if (!ui || JSON.stringify(now) === JSON.stringify(ui.saved)) return;
    ui.list = merged(ui.list, ui.base, now); ui.base = now.slice(); ui.saved = now.slice();
    ui.msg = 'Someone else changed the agents. This is their list with your changes. Check it, then save.';
  }

  var agent = function (id) { return global.GVC_AGENT ? global.GVC_AGENT(id) : null; };
  var nameOf = function (id) { var a = agent(id); return a ? a.name : 'Unknown agent (' + id + ')'; };
  /* the same people and the same lead (the first id); the order after the lead is not a difference (it is what samePointPerson, asana-map.js, skips a write for) */
  var same = function (a, b) {
    a = a || []; b = b || [];
    return a.length === b.length && a[0] === b[0] && JSON.stringify(a.slice().sort()) === JSON.stringify(b.slice().sort());
  };
  var WAIT_MS = 5 * 60 * 1000;   // after a write lands, the next Asana read takes about a minute: the "now suggests" note waits this long

  /* the newest agents write to Asana's Point Person (asana_writes, field agentIds): { state: 'waiting'|'done'|'failed', ... } or null */
  function writeOf(ctx) {
    var w = ctx.agentWrite;
    if (!w || ctx.kind === 'pitch' || ctx.kind === 'dev' || !global.GVC_MARKETS.pointPerson(ctx.row.market)) return null;
    if (w.status === 'waiting' || w.status === 'working') return { state: 'waiting' };
    if (w.status === 'failed') return window.GVC_ASANA_FIX.stale(w, Date.now()) ? null : { state: 'failed', text: window.GVC_ASANA_FIX.failedText(w.error) };
    if (w.status === 'done') return { state: 'done', at: w.done_at };
    return null;
  }

  /* why some of the Point Person's initials were not suggested (CB, past members, unknown) */
  function whyNot(point) {
    var map = global.GVC_ROSTER_INITIALS || {}, out = [];
    String(point || '').split(/[\/,&+\s]+/).filter(Boolean).forEach(function (ini) {
      if (!(ini in map) && ini.toUpperCase() in map) ini = ini.toUpperCase();
      if (!(ini in map)) out.push(ini + ' isn\'t a set of initials the workspace knows, so it isn\'t suggested.');
      else if (map[ini] === null) out.push(ini + ' could be more than one person, so pick by hand.');
      else if (/^past:/.test(map[ini])) out.push(ini + ' is ' + map[ini].slice(5) + ', no longer on the team.');
      else if (/^other:/.test(map[ini])) out.push(ini + ' is ' + map[ini].slice(6) + ', who isn\'t on the agents roster.');
    });
    return out;
  }

  function person(id, i, ctx, edit) {
    var esc = ctx.esc, a = agent(id);
    var pic = a ? '<img class="aph" src="' + esc(a.face) + '" alt="">' : '<span class="aph">' + ctx.I('people') + '</span>';
    var reach = a && !edit ? [a.mobile || a.phone ? 'M ' + (a.mobile || a.phone) : '', a.email || ''].filter(Boolean) : [];
    var who = a ? '<div class="an">' + esc(a.name) + (i === 0 ? ' <span class="chip">Point person</span>' : '') + '</div><div class="at">' + esc(a.title) + '</div>' +
                  (reach.length ? '<div class="at ac">' + reach.map(esc).join('<br>') + '</div>' : '')
                : '<div class="an">' + esc('Unknown agent (' + id + ')') + '</div><div class="at">No longer on the roster</div>';
    var btn = '';
    if (edit) {
      btn = '<span class="ab"><button class="b sm" type="button" data-up="' + i + '" aria-label="Move ' + esc(nameOf(id)) + ' up"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
        '<button class="b sm" type="button" data-down="' + i + '" aria-label="Move ' + esc(nameOf(id)) + ' down"' + (i === ui.list.length - 1 ? ' disabled' : '') + '>↓</button>' +
        '<button class="b sm" type="button" data-rm="' + i + '" aria-label="Remove ' + esc(nameOf(id)) + '">×</button></span>';
    } else if (!a && ctx.canAgents) {
      btn = '<span class="ab"><button class="b sm" type="button" data-drop="' + esc(id) + '" aria-label="Remove ' + esc(nameOf(id)) + '">×</button></span>';
    }
    return '<li class="agent" data-id="' + esc(id) + '">' + pic + '<div class="aw">' + who + '</div>' + btn + '</li>';
  }

  function picker(ctx) {
    var esc = ctx.esc, market = ctx.row.market, q = (ui.search || '').toLowerCase();
    var roster = (global.GVC_ROSTER || []).filter(function (a) { return ui.list.indexOf(a.id) === -1; })
      .filter(function (a) { return !q || a.name.toLowerCase().indexOf(q) !== -1; });
    var here = roster.filter(function (a) { return !a.market || !market || a.market === market; });
    var rest = roster.filter(function (a) { return here.indexOf(a) === -1; });
    var item = function (a) { return '<li><button class="b sm" type="button" data-add="' + esc(a.id) + '">+ ' + esc(a.name) + '</button></li>'; };
    return '<div class="apick"><input class="inp" id="agSearch" placeholder="Search agents" aria-label="Search agents" value="' + esc(ui.search || '') + '">' +
      '<ul class="aopts">' + (here.map(item).join('') || '<li class="soft">No one else' + (market ? ' in ' + esc(market) : '') + '.</li>') + '</ul>' +
      (rest.length ? (ui.all ? '<ul class="aopts">' + rest.map(item).join('') + '</ul>' : '<button class="link" type="button" id="agAll">Show everyone (' + rest.length + ' more)</button>') : '') + '</div>';
  }

  function html(ctx) {
    var esc = ctx.esc, core = ctx.row.core || {}, ids = core.agentIds || [], sug = core.suggestedAgentIds || [];
    var point = (ctx.row.asana || {}).pointPerson || null, conf = core.agentsConfirmed || null;
    var body = '';
    catchUp(core);
    if (ui) {
      body = (ui.list.length ? '<ol class="agents">' + ui.list.map(function (id, i) { return person(id, i, ctx, true); }).join('') + '</ol>' : '<p class="soft">No agents picked.</p>') +
        picker(ctx) + '<div class="fbtn"><button class="b primary sm" type="button" id="agSave">Save agents</button><button class="b sm" type="button" id="agCancel">Cancel</button></div>';
    } else if (ids.length) {
      body = '<ol class="agents">' + ids.map(function (id, i) { return person(id, i, ctx, false); }).join('') + '</ol>';
      if (conf && conf.on) body += '<p class="soft as">Confirmed ' + esc(ctx.W.fmtDay(conf.on)) + (conf.by ? ' by ' + esc(conf.by) : '') + '.</p>';
      var wr = writeOf(ctx);
      // our own write: no "ask the team" note while it waits, failed, or has just landed (the next Asana read follows within about a minute)
      var fresh = wr && wr.state === 'done' && wr.at && Date.now() - Date.parse(wr.at) < WAIT_MS;
      if (conf && sug.length && global.GVC_MARKETS.pointPerson(ctx.row.market) && !same(conf.from, sug) && !(wr && (wr.state !== 'done' || fresh))) {
        body += '<p class="aw-n" role="note">' + ctx.I('alert') + esc('Asana\'s Point Person now suggests ' + sug.map(nameOf).join(', ') + '. The confirmed agents stay; if they are right, ask the team to update the Point Person in Asana.') + '</p>';
      }
    } else if (sug.length) {
      body = '<p class="asug">' + esc('Asana suggests ' + sug.map(nameOf).join(', ') + (point ? ' (from ' + point + ')' : '') + (ctx.canAgents ? '. Confirm?' : '. Not confirmed yet.')) + '</p>';
    } else {
      body = '<p class="soft">No agents yet' + (point ? '. Asana\'s Point Person is ' + esc(point) : '') + '.</p>';
    }
    var wl = !ui && ids.length ? writeOf(ctx) : null;
    if (wl) {
      body += '<p class="soft as" id="agWrite" data-state="' + wl.state + '">' + esc(wl.state === 'waiting' ? 'Waiting to go to Asana' :
        wl.state === 'done' ? 'Sent to Asana\'s Point Person' + (wl.at ? ' ' + ctx.W.fmtDay(wl.at) : '') : wl.text) + '</p>';
    }
    var why = !ids.length && !ui ? whyNot(point) : [];
    if (why.length) body += '<ul class="awhy">' + why.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul>';
    var mm = (ctx.job.match || []).filter(function (m) { return m.code === 'M11' && (!ctx.see || ctx.see.errorInScope(m, ctx.job)); });   // an agent has no Errors lines
    if (mm.length) body += '<ul class="mm">' + mm.map(function (m) { return '<li><span class="code" title="M11">' + esc(window.GVC_WORDS ? GVC_WORDS.check('M11') : 'M11') + '</span><span>' + esc(m.text) + '</span></li>'; }).join('') + '</ul>';
    var acts = '';
    if (ctx.canAgents && !ui) {
      acts = (!ids.length && sug.length ? '<button class="b primary sm" type="button" id="agConfirm">Confirm</button>' : '') +
        '<button class="b sm" type="button" id="agChange">' + (ids.length || sug.length ? 'Change' : 'Add') + '</button>' +
        (wl && wl.state === 'failed' ? '<button class="b sm" type="button" id="agRetry">Try again</button>' : '');
    }
    return '<div class="card" id="agentsCard" data-collapse="off"><div class="card-h"><div><h2>Agents</h2></div></div>' +
      body + (acts ? '<div class="fbtn">' + acts + '</div>' : '') + '<p class="fmsg" id="agMsg" role="alert">' + esc((ui && ui.msg) || '') + '</p></div>';
  }

  function needs(ctx) { var w = writeOf(ctx); return !!ui || !!(w && w.state === 'failed'); }
  function people(ids, plain) {
    var esc = global.GVC_ESC, who = function (main, small) { return '<span class="who-n"><b>' + main + '</b>' + (plain ? '' : '<small>' + esc(small) + '</small>') + '</span>'; };
    var pic = function (id) { var a = agent(id); return a ? '<img src="' + esc(a.face) + '" alt="">' : ''; };
    return ids.length < 3 ? ids.map(function (id, i) { return '<span class="who-1"><span class="faces">' + pic(id) + '</span>' + who(names([id]), i ? 'Agent' : 'Point person') + '</span>'; }).join('')
      : '<span class="faces">' + ids.slice(0, 4).map(pic).join('') + '</span>' + who(names(plain ? ids : ids.slice(0, 1)), 'Point person, with ' + (ids.length - 1) + ' more');
  }
  function show(ids) { return ids.length ? '<div class="who">' + people(ids, true) + '</div>' : ''; }
  function faces(ctx, plain) {
    var core = ctx.row.core || {}, ids = core.agentIds || [], sug = core.suggestedAgentIds || [];
    var point = (ctx.row.asana || {}).pointPerson || '';
    if (!ids.length && !ctx.canAgents && !sug.length && !point) return '';   // a reader has nothing to open
    return '<button class="who" type="button" id="agentsBtn"' + JP.fold.attrs('agents', needs(ctx)) + '>' + (ids.length ? people(ids, plain)
      : ctx.canAgents ? named(sug.length ? 'Confirm the agents' : 'Add the agents', sug.length ? names(sug) : global.GVC_ESC(point))
      : sug.length ? named(names(sug), 'Not confirmed yet') : named('No agents yet', global.GVC_ESC(point))) + CHEVRON + '</button>';
  }

  var CHEVRON = '<svg class="who-v" width="14" height="14" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="m 2.5 4.5 l 3.5 3.5 l 3.5 -3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function named(main, small) { return '<span class="who-n"><b>' + main + '</b>' + (small ? '<small>' + small + '</small>' : '') + '</span>'; }   // both already escaped
  function names(ids) { return ids.map(function (id) { return '<span class="nm">' + global.GVC_ESC(nameOf(id)) + '</span>'; }).join(', '); }   // a line breaks between two names, never inside one

  function wire(host, ctx) {
    var r = ctx.row, core0 = r.core || {};
    var redraw = function () { host.innerHTML = html(ctx); wire(host, ctx); };
    var on = function (sel, fn) { var e = host.querySelector(sel); if (e) e.addEventListener('click', fn); };
    var msg = host.querySelector('#agMsg');
    var save = function (list) {
      host.querySelectorAll('button').forEach(function (b) { b.disabled = true; });
      msg.textContent = 'Saving…';
      var core = JP.clone(core0);
      var before = core.agentIds || [];
      core.agentIds = list;
      // from = the list being written, so once Asana's Point Person says it too (our own write, read back) M11 stays quiet
      core.agentsConfirmed = { from: list.slice(), on: ctx.W.today(), by: global.GVC_PROPS.realName(ctx.me) || 'Matt' };
      return JP.save(ctx.table, r, { core: core }, [{ field: 'agentIds', old_value: before, new_value: list }])
        .then(function () { ui = null; return JP.reload(); }, function (e) {
          var m = global.document.getElementById('agMsg');
          // someone else saved this listing first: the page has been read again and says what changed (catchUp), or that nothing in this list did
          if (e.conflict) { if (m && !(ui && ui.msg)) m.textContent = ui ? 'This page changed while you were choosing. Your list is still here: save it again.' : e.message; return; }
          if (ui) ui.msg = e.message;
          host.querySelectorAll('button').forEach(function (b) { b.disabled = false; });
          if (m) m.textContent = e.message;
        });
    };
    on('#agRetry', function () { save((core0.agentIds || []).slice()); });
    on('#agConfirm', function () { save((core0.suggestedAgentIds || []).slice()); });
    on('#agChange', function () {
      var from = core0.agentIds && core0.agentIds.length ? core0.agentIds : core0.suggestedAgentIds || [];
      ui = { list: from.slice(), base: from.slice(), saved: (core0.agentIds || []).slice(), search: '', all: false, msg: '' }; redraw();
    });
    host.querySelectorAll('[data-drop]').forEach(function (b) {
      b.addEventListener('click', function () { save((core0.agentIds || []).filter(function (id) { return id !== b.dataset.drop; })); });
    });
    if (!ui) return;
    host.querySelectorAll('[data-up]').forEach(function (b) { b.addEventListener('click', function () { var i = +b.dataset.up; ui.list.splice(i - 1, 0, ui.list.splice(i, 1)[0]); redraw(); }); });
    host.querySelectorAll('[data-down]').forEach(function (b) { b.addEventListener('click', function () { var i = +b.dataset.down; ui.list.splice(i + 1, 0, ui.list.splice(i, 1)[0]); redraw(); }); });
    host.querySelectorAll('[data-rm]').forEach(function (b) { b.addEventListener('click', function () { ui.list.splice(+b.dataset.rm, 1); redraw(); }); });
    host.querySelectorAll('[data-add]').forEach(function (b) { b.addEventListener('click', function () { ui.list.push(b.dataset.add); redraw(); }); });
    on('#agAll', function () { ui.all = true; redraw(); });
    var s = host.querySelector('#agSearch');
    s.addEventListener('input', function () {
      ui.search = s.value; var at = s.selectionStart;
      redraw();
      var n = host.querySelector('#agSearch'); n.focus(); n.setSelectionRange(at, at);
    });
    on('#agCancel', function () { ui = null; redraw(); });
    on('#agSave', function () { ui.msg = ''; save(ui.list.slice()); });
  }

  JP.agents = { html: html, faces: faces, show: show, needs: needs, wire: wire, whyNot: whyNot };
})(window);
