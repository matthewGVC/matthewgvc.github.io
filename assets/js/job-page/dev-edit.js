/* ============================================================
   JOB PAGE: a development's Schedule, changed in Asana from here (0073): a step's dates, a new step, a New Jersey house's own task.

     GVC_JP.devEdit.date(ctx, t, word)  → a step's day: a button that opens its dates, for whoever may change them; else `word` as it was given
     GVC_JP.devEdit.under(ctx, t)       → under that step: its form, or where its change stands
     GVC_JP.devEdit.addBtn(ctx), addForm(ctx)   "Add a step", and its form
     GVC_JP.devEdit.house(ctx)          → "Make its Asana task", for each house that has no listing
     (Add a step's form also carries the one line that says why nothing here can be pressed while the desktop app is quiet)
     GVC_JP.devEdit.said(ctx)           → the line at the top of the card once Asana has a change, with what else moved or now overlaps
     GVC_JP.devEdit.wire(card, ctx, redraw, show)   their controls, and the first read; redraw draws the card again, show(gid, clear) opens a step's phase

   Drawn for whoever may start a development in that market, while the desktop app's switch names it (dev-asks.js switchHas). While the desktop app is
   quiet (switchAway) the buttons stay, shut, a step's date reads as plain words, and one line says why. The page asks the database
   (ask_dev), the desktop app writes to Asana, and nothing is called saved before Asana has it. The schedule is read back about every half hour, so what
   was done here is laid over it until then. What is half typed is kept here, outside what is drawn. Under View as nothing is sent.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {}, DAY = 864e5;
  var st = { row: null };
  function D() { return global.GVC_DEV_EDIT; }
  function client() { return D().client(function (p, i) { return global.GVC_PROPS.call(p, i); }, global.__stepPollMs); }
  function call(p) { return global.GVC_PROPS.call(p); }
  function preview(ctx) { return !!(ctx.me && ctx.me.preview); }
  function able(ctx) { return !!D() && ctx.table === 'dev_projects' && !!ctx.see && !ctx.row.archived_at && ctx.see.can('startDev', ctx.row.market || null); }
  function may(ctx, kind) { return able(ctx) && st.row === ctx.row && st.read && D().switchHas(st.sw, kind, ctx.row.market, st.at); }   // as it stood when the page read it: a page left open keeps its controls and what is typed, and the database refuses an ask once it is off
  function quiet(ctx, kind) { return able(ctx) && !!global.GVC_ASANA_FIX && st.row === ctx.row && st.read && D().switchAway(st.sw, kind, ctx.row.market, st.at); }   // switched on, and the desktop app had gone quiet when the page read it
  function known(ctx) { return able(ctx) && st.row === ctx.row && st.read; }   // what became of an ask is said with the switch off too
  function tasks(ctx) { return (ctx.row.schedule || {}).tasks || []; }
  function task(ctx, gid) { return tasks(ctx).filter(function (t) { return String(t.gid) === String(gid); })[0] || null; }
  function parent(ctx, t) { return tasks(ctx).some(function (x) { return x.parentGid === t.gid; }); }
  function age(iso) { var t = Date.parse(iso); return isNaN(t) ? Infinity : Date.now() - t; }
  function going(a) { return !!a && (a.status === 'waiting' || a.status === 'working'); }
  function locked(key) { var a = newest(key); return st.busy === key || going(a) && age(a.asked_at) < D().WAIT_MS; }   // one ask at a time for each thing; one that never came back lets go after ten minutes
  function keyOf(a) { return a.kind === 'dates' ? String(a.task_gid) : a.kind === 'house' ? 'house' + (a.value.lot || '') : 'add'; }
  function newest(key) { return st.rows.filter(function (a) { return keyOf(a) === key; })[0] || null; }
  function dates(t) { return { start: t.startOn || null, due: t.dueOn || null }; }
  function days(ctx, d) { var f = ctx.W.fmtDay; return d.due ? (d.start ? f(d.start) + ' to ' + f(d.due) : 'due ' + f(d.due)) : 'no date'; }

  var shownFor = {};   // by ask: opened once, so a phase someone folds again stays folded
  function unfold(a) { if (!shownFor[a.id]) { shownFor[a.id] = true; showStep(keyOf(a)); } }
  var showStep = function () {};   // opens a step's phase (build.js), so that a failed save isn't inside a shut one

  /* ---------- drawn ---------- */
  function line(html, role, key) { return '<div class="st-line" data-dv="' + key + '" role="' + role + '" tabindex="-1">' + html + '</div>'; }
  /* name: said at the top of the card, for a step with no row of its own any more: only what became of the ask */
  function standing(ctx, key, name) {
    var a = newest(key), m = !name && st.msg[key], pre = name ? ctx.esc(name) + '. ' : '';
    if (m) return line('<span class="st-bad">' + ctx.esc(m) + '</span>', 'alert', ctx.esc(key));
    if (going(a)) return line(pre + (age(a.asked_at) > D().WAIT_MS ? 'This is taking longer than it should. Check Asana.' : 'Going to Asana'), 'status', ctx.esc(key));
    if (a && failed(a)) return line('<span class="st-bad">' + pre + (a.kind === 'step' ? ctx.esc(a.label) + '. ' : '') + ctx.esc(D().failed(a.kind, a.error)) + '</span>' + found(ctx, a), 'status', ctx.esc(key));
    return '';
  }
  /* a new step that failed after another was asked for: still said, until that one is asked for again */
  function olderRows() {
    var l = st.rows.filter(function (a) { return a.kind === 'step'; }), same = function (a, b) { return D().sameName(a.label, b.label) && String(a.value.parentGid || '') === String(b.value.parentGid || '') && String(a.value.section || '') === String(b.value.section || ''); };
    return l.filter(function (a, i) { return i > 0 && failed(a) && !l.slice(0, i).some(function (b) { return same(a, b); }); });
  }
  function older(ctx) {
    return olderRows().map(function (a) { return '<div class="st-line"><span class="st-bad">' + ctx.esc(a.label) + '. ' + ctx.esc(D().failed(a.kind, a.error)) + '</span></div>'; }).join('');
  }
  /* a house that Asana may have already: what stopped it, by name, with a way to it: its page here, its line on New Dev, or Asana when it has neither */
  function found(ctx, a) {
    var x = a.result && a.result.like;
    if (!x || !/^\d+$/.test(x.gid)) return '';
    var here = x.listing ? '?listing=' + encodeURIComponent(x.listing) : x.line ? '../new-dev/#line-' + x.gid : '';
    return ' <a class="linkq" href="' + ctx.esc(here || D().taskLink(x.gid)) + '"' + (here ? '' : ' target="_blank" rel="noopener"') + '>Open ' + ctx.esc(x.name) + (here ? '' : ' in Asana') + '</a>';
  }
  function acts(ctx, go, id) {
    if (shutFor(ctx)) unasked(st.open);   // no "press Save again" beside a Save that can't be pressed
    return '<div class="dv-acts"><button class="b sm primary" type="submit" id="' + id + '"' + (st.busy || preview(ctx) || shutFor(ctx) ? ' disabled' + (preview(ctx) || st.busy ? '' : ' aria-describedby="dvAway"') : '') + '>' + go + '</button><button class="b sm" type="button" data-dv-no>Cancel</button>' +
      (preview(ctx) ? '<span class="sa-pre">Preview only</span>' : '') + '</div>';
  }
  function shutFor(ctx) { return !!st.open && quiet(ctx, st.open === 'add' ? 'step' : /^house/.test(st.open) ? 'house' : 'dates'); }
  function field(id, label, type, value, more) { return '<label class="dv-f"><span class="lbl">' + label + '</span><input class="inp" type="' + type + '" id="' + id + '" value="' + value + '"' + (more || '') + shutIn() + '></label>'; }
  function shutIn() { return st.busy && st.busy === st.open ? ' disabled' : ''; }   // while it is being sent, what is typed is what was sent

  function date(ctx, t, word) {
    if (t.completed || !may(ctx, 'dates') || parent(ctx, t)) return word;   // a step with smaller steps under it is changed in Asana
    return '<button class="dv-date" type="button" data-date="' + ctx.esc(t.gid) + '" aria-expanded="' + (st.open === String(t.gid)) + '"' + (locked(String(t.gid)) ? ' disabled' : '') + '>' + (word || 'No date') + '<span class="sr">. Change the dates of ' + ctx.esc(t.name) + '</span></button>';
  }
  function under(ctx, t) {
    var key = String(t.gid);
    if (t.completed || !known(ctx)) return '';
    if (st.open !== key) return standing(ctx, key);
    var d = st.draft[key] || (st.seen[key] = dates(t), st.draft[key] = dates(t));
    return '<form class="dv-form" data-dates="' + ctx.esc(key) + '" aria-label="Dates of ' + ctx.esc(t.name) + '">' + (t.milestone ? '' : field('dvStart', 'Start', 'date', ctx.esc(D().dateOut(d.start)))) + field('dvDue', 'Due', 'date', ctx.esc(D().dateOut(d.due))) + acts(ctx, 'Save', 'dvSave') +
      '<p class="soft">' + ctx.esc(D().question('dates')) + '</p>' + standing(ctx, key) + '</form>';
  }
  function places(ctx) {
    var B = global.GVC_DEVBUILD;
    return D().phasesOf(ctx.row.schedule).map(function (p) {
      var s = B.sectionLabel(p.section), t = p.parentGid && task(ctx, p.parentGid);
      return { key: p.parentGid ? 'p:' + p.parentGid : 's:' + p.section, label: p.parentGid ? s + ': ' + p.label + (t && t.completed ? ' (finished)' : '') : s, value: p.parentGid ? { parentGid: p.parentGid } : { section: p.section } };
    });
  }
  function addBtn(ctx) {
    var shut = quiet(ctx, 'step');
    return !ctx.row.schedule || !shut && !may(ctx, 'step') || !places(ctx).length ? '' : '<button class="linkq" type="button" id="dvAdd" aria-expanded="' + (st.open === 'add') + '"' + (shut ? ' disabled aria-describedby="dvAway"' : locked('add') ? ' disabled' : '') + '>Add a step</button>';
  }
  /* why nothing can be pressed while the desktop app is quiet: once on the card, beside the house's button where there is one */
  function shutLots(ctx) { return quiet(ctx, 'house') ? lots(ctx).filter(function (lot) { var a = newest('house' + (lot || '')); return !(a && a.status === 'done'); }) : []; }
  function houseShut(ctx) { return shutLots(ctx).length > 0; }
  function away(ctx, at) {
    var T = JP.stepAsk, some = !!ctx.row.schedule, house = houseShut(ctx), ticks = some && !!T && T.quiet(ctx),
      ours = some && (quiet(ctx, 'step') && places(ctx).length > 0 || quiet(ctx, 'dates') && tasks(ctx).some(function (t) { return !t.completed && !parent(ctx, t); }));
    if (at !== (house ? 'house' : 'add') || !house && !ticks && !ours) return '';
    // the two switches are stamped minutes apart: while one is still good, only what is shut is said to be
    var what = ticks && !ours && (may(ctx, 'dates') || may(ctx, 'step')) ? 'which steps are done' : ours && !ticks && !!T && T.live(ctx) ? 'the dates and steps' : ticks || ours ? 'the schedule' : '';
    var which = shutLots(ctx).map(function (l) { return l ? 'House ' + l : 'this house'; }).join(' and ');
    if (house) what = which + (what === 'the schedule' ? ' and ' + (which === 'this house' ? 'its' : 'the') + ' schedule' : what ? ' and ' + what : '');
    return '<div class="st-line" id="dvAway" tabindex="-1">' + ctx.esc(global.GVC_ASANA_FIX.awaySays(what)) + '</div>';
  }
  function addForm(ctx) { return away(ctx, 'add') + addBody(ctx); }
  function addBody(ctx) {
    if (!ctx.row.schedule || !known(ctx)) return '';
    if (st.open !== 'add') return standing(ctx, 'add') + older(ctx);
    var d = st.draft.add = st.draft.add || {}, esc = ctx.esc;
    return '<form class="dv-form" id="dvAddForm" aria-label="Add a step">' + field('dvName', 'Step', 'text', esc(d.name || ''), ' maxlength="' + D().NAME_MAX + '" autocomplete="off"') +
      '<label class="dv-f"><span class="lbl">Under</span><select class="inp" id="dvPlace"' + shutIn() + '><option value="">Choose</option>' + places(ctx).map(function (p) { return '<option value="' + esc(p.key) + '"' + (p.key === d.place ? ' selected' : '') + '>' + esc(p.label) + '</option>'; }).join('') + '</select></label>' +
      field('dvStart', 'Start, if known', 'date', esc(D().dateOut(d.start))) + field('dvDue', 'Due, if known', 'date', esc(D().dateOut(d.due))) + acts(ctx, 'Add it', 'dvAddGo') +
      '<p class="soft">' + esc(D().question('step')) + '</p>' + standing(ctx, 'add') + '</form>';
  }
  /* the houses with no listing yet: [null] for one home, 1 and 2 on a two-home lot */
  function lots(ctx) {
    var W = ctx.W, d = ctx.row, n = W.homesOf(d) === 2 ? 2 : 1;
    if (!known(ctx) || (d.facts || {}).kind !== 'sfh' || (d.status || 'active') !== 'active' || !st.houses || !/^\s*\d/.test((d.facts || {}).address || d.label || '')) return [];
    var live = st.houses.filter(function (p) { return p.side !== 'buy' && p.stage !== 'Archived'; });
    return n === 1 ? (live.length ? [] : [null]) : [1, 2].filter(function (l) { return !live.some(function (p) { return W.homeNo(d, p) === l; }); });
  }
  function house(ctx) {
    return lots(ctx).map(function (lot) {
      var key = 'house' + (lot || ''), a = newest(key), name = lot ? 'House ' + lot : 'This house', esc = ctx.esc;
      if (a && a.status === 'done') {
        var r = a.result || {};
        return line(name + ' is in TJ New Dev in Asana. Its listing shows here after the next read.' + (r.townLeftOut ? ' Asana\'s town list has no ' + esc(r.townLeftOut) + ', so its town is blank there.' : '') +
          (/^\d+$/.test(String(r.gid || '')) ? ' <a class="linkq" href="' + esc(D().taskLink(r.gid)) + '" target="_blank" rel="noopener">Open in Asana</a>' : ''), 'status', key);
      }
      var used = (st.lines || []).some(function (l) { return !l.gone_at && (lot === null || String(l.lot) === String(lot)); });
      var shut = quiet(ctx, 'house'), on = shut || may(ctx, 'house'), how = standing(ctx, key);
      if (st.open !== key && !on && !how) return '';
      if (st.open !== key) return '<div class="dv-house"><span>' + name + ' has no listing here yet.</span>' + (locked(key) || !on ? '' : '<button class="linkq" type="button" data-house="' + (lot || '') + '" id="dvHouse' + (lot || '') + '"' + (shut ? ' disabled aria-describedby="dvAway"' : '') + '>' + (used ? 'Add it to TJ New Dev' : 'Make its Asana task') + '</button>') + how + '</div>';
      return '<form class="dv-form" data-house-form="' + (lot || '') + '" aria-label="' + name + ' in Asana"><p class="dv-q">' + (lot ? 'House ' + lot + '. ' : '') + esc(D().question('house', { line: used, name: D().houseName((ctx.row.facts || {}).address || ctx.row.label, lot) })) + '</p>' + acts(ctx, used ? 'Add it' : 'Make the task', 'dvHouseGo') + standing(ctx, key) + '</form>';
    }).join('') + away(ctx, 'house');
  }
  function said(ctx) {
    if (!able(ctx) || st.row !== ctx.row) return '';
    return st.told.map(function (a) { return tellOf(ctx, a); }).join('') + lost(ctx);
  }
  /* an ask about a step that is finished or gone since: or has smaller steps under it now: it has no row of its own, so it is said here, by name */
  function lost(ctx) {
    if (!st.read) return '';
    var x = st.refused, on = x && x.name && refusal() ? task(ctx, x.key) : null, own = x && x.name && refusal() && (!on || on.completed || parent(ctx, on)) ? line('<span class="st-bad">' + ctx.esc(x.name + '. ' + refusal()) + '</span>', 'alert', ctx.esc(x.key)) : '';
    return own + st.rows.filter(function (a) { var t = task(ctx, a.task_gid); return a.kind === 'dates' && newest(keyOf(a)) === a && (!t || t.completed || parent(ctx, t)); }).map(function (a) { return standing(ctx, keyOf(a), a.label); }).join('');
  }
  function failed(a) { return a.status === 'failed' && age(a.done_at || a.asked_at) < DAY; }
  /* in the card's heading, which shows while the card is folded (a phone starts that way) */
  // never "not saved": one Asana didn't answer may have gone through, and the line under the step says which it was
  function refusal() { return st.refused && st.msg[st.refused.key] || ''; }
  function headNote(ctx) { return known(ctx) && (refusal() || olderRows().length || st.rows.some(function (a) { return newest(keyOf(a)) === a && failed(a) && (a.kind !== 'house' || lots(ctx).some(function (l) { return 'house' + (l || '') === keyOf(a); })); })) ? 'A change to check. ' : ''; }
  /* what an answer has to say about other steps, as they stand now: one put right since is left out (the overlap rule is the desktop app's, dev-asks.js there) */
  function news(ctx, a) {
    var r = a.result || {}, mine = task(ctx, a.task_gid), due = mine ? mine.dueOn : r.due;
    if (a.kind !== 'dates') return null;
    var moved = (r.moved || []).filter(function (x) { var t = task(ctx, x.gid); return !t ? !x.here : !t.completed && (t.startOn || null) === (x.start || null) && (t.dueOn || null) === (x.due || null); });
    var over = (r.overlap || []).filter(function (x) { var t = task(ctx, x.gid); return !t ? !x.here : !t.completed && !!due && !!(t.startOn || t.dueOn) && (t.startOn || t.dueOn) < due; });
    return moved.length || over.length || r.unread ? { moved: moved, overlap: over } : null;
  }
  /* an answer is told until the next thing is done here; one with news about other steps stays, so a warning is never lost to a later answer */
  function hush(ctx) { st.told = st.told.filter(function (a) { return !!news(ctx, a); }); }
  function tell(ctx, b) {
    var was = b.kind === 'dates' && st.told.filter(function (a) { return keyOf(a) === keyOf(b); })[0], old = was ? news(ctx, was) || {} : {}, r = b.result || {};
    // the same step changed again: what its last answer said about the others stays while it is true. `here`: on this schedule now, so gone later means deleted
    var all = function (now, then) { return (now || []).concat((then || []).filter(function (x) { return !(now || []).some(function (y) { return y.gid === x.gid; }); })).map(function (x) { return Object.assign({ here: !!task(ctx, x.gid) }, x); }); };
    var told = Object.assign({}, b, { result: Object.assign({}, r, { moved: all(r.moved, old.moved), overlap: all(r.overlap, old.overlap), unread: r.unread || !!was && !b.sent_at && was.result.unread }) });
    st.told = [told].concat(st.told.filter(function (a) { return keyOf(a) !== keyOf(b); }));
  }
  function tellOf(ctx, a) {
    var r = a.result || {}, n = news(ctx, a) || { moved: [], overlap: [] }, esc = ctx.esc, go = function (l) { return l.map(function (x) {
      var t = task(ctx, x.gid), text = esc(x.name) + (x.due ? ', ' + esc(days(ctx, x)) : '');
      return t && !t.completed && !parent(ctx, t) && may(ctx, 'dates') ? '<button class="linkq" type="button" data-date-go="' + esc(x.gid) + '">' + text + '</button>' : '<span>' + text + '</span>'; }).join(' '); };
    if (a.kind === 'house') return '';
    if (a.kind === 'step') return '<div class="st-said" role="status" tabindex="-1">' + esc((r.found ? 'It was in Asana already, from the last try: ' : 'Added in Asana: ') + a.label + (r.otherDates ? '. Its dates in Asana aren\'t the ones you typed. Change them there, or on the step once it shows here.' : '')) + '</div>';
    // changed again since, here or in Asana: these are not its dates any more, and only what still stands about other steps is said
    var t = task(ctx, a.task_gid), same = !t || (t.startOn || null) === (r.start || null) && (t.dueOn || null) === (r.due || null);
    if (!same && !n.moved.length && !n.overlap.length && !r.unread) return '';
    return '<div class="st-said" role="status" tabindex="-1"><span>' + esc(same ? 'Saved in Asana: ' + a.label + ', ' + days(ctx, r) + '.' : a.label + ', ' + days(ctx, dates(t)) + '.') + '</span>' + (n.moved.length ? '<i class="dv-br"></i><span>Asana also moved:</span> ' + go(n.moved) : '') +
      (n.overlap.length ? '<i class="dv-br"></i><span>' + esc(a.label) + ' now overlaps:</span> ' + go(n.overlap) : '') + (r.unread ? '<span>The steps after it couldn\'t be checked. Look at them in Asana.</span>' : '') + '</div>';
  }

  /* ---------- what was done here since Asana was last read ---------- */
  function setDates(ctx, gid, d) {
    var t = task(ctx, gid), ahead = (ctx.row.overview || {}).asanaOpen;
    if (!t) return;
    if (D().completionStep(tasks(ctx), ahead) === t) ahead.tco = d.due || null;   // the completion date in Facts is this step's day
    t.startOn = d.start || null; t.dueOn = d.due || null;
  }
  function lay(ctx, a) {
    var r = a.result || {}, v = a.value || {};
    if (a.kind === 'dates') { setDates(ctx, a.task_gid, r); (r.moved || []).forEach(function (m) { setDates(ctx, m.gid, m); }); }
    if (a.kind === 'step' && r.gid && ctx.row.schedule && !task(ctx, r.gid) && !r.found) tasks(ctx).push({ gid: String(r.gid), name: a.label, parentGid: v.parentGid || null, section: v.parentGid ? null : v.section, startOn: v.start || null, dueOn: v.due || null, completed: false, milestone: false, deps: [], link: D().taskLink(r.gid) });
  }

  /* somebody changed it in Asana meanwhile: the page has Asana's dates, and only what was typed stays typed. Save again uses it */
  function newer(ctx, b) {
    var key = keyOf(b), now = { start: b.result.start || null, due: b.result.due || null }, d = st.draft[key];
    setDates(ctx, key, now); st.seen[key] = Object.assign({}, now);
    if (!d) return;
    ['start', 'due'].forEach(function (k) { if ((d[k] || null) === ((b.seen || {})[k] || null)) d[k] = now[k]; });
    st.msg[key] = 'Not saved: Asana has something newer, ' + days(ctx, now) + '. Save again to use yours.'; if (!st.open) st.open = key;
  }
  function isNewer(b) { return b.kind === 'dates' && b.status === 'failed' && !!b.result && b.error === D().SAY.changed; }

  /* a change that wasn't saved, or may have been, with the dates Asana had when it ended */
  function hasNow(b) { return b.kind === 'dates' && b.status === 'failed' && !!b.result; }

  function begin(ctx, redraw, tries) {
    var d = ctx.row, kept = st.row && st.row.id === d.id ? st : {}, id = encodeURIComponent(d.id), nj = d.market === 'NJ' && (d.facts || {}).kind === 'sfh', none = function () { return null; }, since = encodeURIComponent(new Date(Date.now() - 2 * DAY).toISOString());   // by when it ended too: one that waited for days while the app was off is said when it fails
    var mine = st = { row: d, sw: null, rows: kept.rows || [], read: false, open: kept.open || null, draft: kept.draft || {}, seen: kept.seen || {}, msg: kept.msg || {}, told: kept.told || [], at: 0, busy: kept.busy || false, year: kept.year || {}, refused: kept.refused || null, houses: null, lines: null };
    Promise.all([client().sw(), call('/rest/v1/dev_asks?dev_project_id=eq.' + id + '&kind=in.(dates,step,house)&or=(asked_at.gte.' + since + ',done_at.gte.' + since + ',status.in.(waiting,working))&select=*&order=asked_at.desc&limit=100'),
      call('/rest/v1/sync_runs?kind=eq.asana&ok=is.true&select=started_at&order=started_at.desc&limit=1'),
      nj ? call('/rest/v1/properties?or=(dev_project_id.eq.' + id + (d.house_listing_id ? ',id.eq.' + encodeURIComponent(d.house_listing_id) : '') + ')&select=id,side,stage,core,dev_project_id').then(null, none) : null,
      nj ? call('/rest/v1/dev_pipeline?dev_project_id=eq.' + id + '&select=lot,gone_at').then(null, none) : null]).then(function (r) {
      if (st !== mine) return;
      var from = Date.parse(((r[2] || [])[0] || {}).started_at);
      mine.sw = r[0]; mine.rows = r[1] || []; mine.houses = r[3]; mine.lines = r[4]; mine.at = Date.now(); mine.read = true;
      if (mine.open && mine.open !== 'add' && !/^house/.test(mine.open)) { var t = task(ctx, mine.open); if (!t || t.completed) mine.open = null; }
      var fresh = mine.rows.filter(function (a) { return (a.status === 'done' || hasNow(a)) && !(from > Date.parse(a.done_at)); }).reverse();
      var waited = function (a) { return (kept.rows || []).some(function (x) { return x.id === a.id && going(x); }); };   // it came back while the page was being read again
      // every answer is laid on the schedule first: only then is it known which warnings still stand
      fresh.forEach(function (a) {
        var key = keyOf(a);
        if (a.status === 'done') { lay(ctx, a); if (waited(a) && mine.open !== key) delete mine.draft[key]; }
        else if (isNewer(a) && waited(a) && newest(key) === a) newer(ctx, a); else setDates(ctx, key, a.result);
      });
      var done = fresh.filter(function (a) { return a.status === 'done'; });
      if (done.some(waited)) hush(ctx);
      done.forEach(function (a) {   // each step once, at its last save, with what its earlier ones said that is still true
        var key = keyOf(a), all = done.filter(function (x) { return keyOf(x) === key; }), last = all[all.length - 1];
        if (a !== last || mine.told.some(function (x) { return x.id === a.id; })) return;
        if (all.some(waited) || all.some(function (x) { return x.asked_by === (ctx.me || {}).name && news(ctx, x); })) all.forEach(function (x) { tell(ctx, x); });   // the page opened again: a warning about another step still stands
      });
      mine.rows.forEach(function (a) { if (a.kind === 'dates' && failed(a) && newest(keyOf(a)) === a) unfold(a); });
      unread(ctx, mine.open);
      if (fresh.length && JP.redraw) JP.redraw(); else redraw();
      mine.rows.filter(going).forEach(function (a) { follow(ctx, redraw, a, !(age(a.asked_at) < D().WAIT_MS)); });
    }, function () { if (tries !== 20) setTimeout(function () { if (st === mine) begin(ctx, redraw, (tries || 0) + 1); }, global.__stepPollMs || 15000); });   // unreadable: nothing to press, and the schedule reads as Asana was last read; tried again for five minutes
  }
  /* drawn again under someone's hands: a box being typed in keeps the focus, and its place in the text */
  function draw(redraw, whole) {
    var on = global.document.activeElement, id = on && /^dv/.test(on.id || '') ? on.id : '', at = null; try { at = id && on.selectionStart; } catch (e) { /* a date has none */ }
    if (whole && JP.redraw) JP.redraw(); else redraw();
    var x = id && global.document.getElementById(id); if (!x || x === global.document.activeElement) return;
    x.focus({ preventScroll: true }); try { if (typeof at === 'number') x.setSelectionRange(at, at); } catch (e) { /* the same */ }
  }
  function follow(ctx, redraw, a, late) {
    var mine = st;
    client().wait(a, function () { return st === mine; }, late).then(function (b) {
      if (st !== mine) return;
      var ok = free();
      if (!b) { if (!late) { redraw(); follow(ctx, redraw, a, true); } return; }   // ten minutes: standing() says to check Asana
      mine.rows = mine.rows.map(function (x) { return x.id === b.id ? b : x; });
      var key = keyOf(b);
      if (mine.rows.some(function (x) { return x !== b && key !== 'add' && keyOf(x) === key && x.status === 'done' && Date.parse(x.done_at) > Date.parse(b.done_at); })) return redraw();   // a later save of the same step came back first: its dates stand
      if (b.status === 'done') { if (mine.open !== key) delete mine.draft[key]; delete mine.msg[key]; lay(ctx, b); hush(ctx); tell(ctx, b); if (mine.open !== key) unread(ctx, mine.open); return draw(redraw, true), land(b.kind === 'house' ? key : null, ok); }
      if (isNewer(b)) { newer(ctx, b); return draw(redraw, true), land(key, ok); }
      if (hasNow(b)) { setDates(ctx, key, b.result); if (mine.open) unread(ctx, mine.open); }
      if (b.kind === 'dates') unfold(b);
      draw(redraw, hasNow(b)); land(key, ok);   // Asana's dates are on the other cards too
    });
  }
  /* a step's form that was only looked at has the dates as they are now; one that was typed in keeps what was typed */
  function unread(ctx, key) {
    var t = key && task(ctx, key), was = st.draft[key], old = st.seen[key]; if (!t) return;
    if (!was || !old || ((was.start || null) === old.start && (was.due || null) === old.due)) { st.draft[key] = dates(t); st.seen[key] = dates(t); }
  }
  /* may an answer that comes later take the focus? Asked before the page is drawn again, which drops it: only when nobody is anywhere else */
  function free() { var on = global.document.activeElement; return !on || on === global.document.body || on.tagName === 'H2' || on.matches('.st-line[data-dv],.st-said'); }   // step-ask.js's question is somewhere
  /* the reply to the button just pressed, slow or not: also while they are still in its form, or on the card's own button, where the focus went as the form was drawn again */
  function still(key) { var on = global.document.activeElement; return free() || st.open === key && on.matches('.dv-form *,#schedCard .cz-btn'); }
  /* the button that was pressed is gone: a keyboard or a screen reader goes on from what was said about it */
  function land(key, ok) {
    var x = global.document.querySelector(key ? '#schedCard [data-dv="' + CSS.escape(key) + '"]' : '#schedCard .st-said');
    if (x && ok) x.focus({ preventScroll: true });
  }
  function asked(key) { var y = st.year = st.year || {}; return y[key] = y[key] || {}; }   // "Is the year right?", for this step
  function unasked(key) { if (key && asked(key).key) { asked(key).key = null; delete st.msg[key]; } }   // cancelled, or another form opened: the question goes with its buttons, and is asked again
  function send(ctx, redraw, key, kind, gid, value, seen) {
    if (st.busy || preview(ctx)) return;
    var bad = D().problem(kind, value, ctx.W.today());
    if (!bad) bad = global.GVC_DEV_START.yearFirst(asked(key), 'devStep', [['Start', value.start], ['Due', value.due]].filter(function (x, i) { return !seen || x[1] !== seen[i ? 'due' : 'start']; }), ctx.W.today(), kind === 'step' ? 'Add it' : 'Save');
    hush(ctx); delete st.msg[key]; st.refused = null;
    if (bad && st.draft[key]) ['start', 'due'].forEach(function (k) { if (st.draft[key][k] === D().PART) st.draft[key][k] = (st.seen[key] || {})[k] || null; });   // drawn with the date it had, never blank
    if (bad) { st.msg[key] = bad; redraw(); return land(key, true); }
    var mine = st; st.busy = key; redraw();
    client().ask(kind, ctx.row.id, gid, value, seen).then(function (a) {
      if (st !== mine) { st.busy = false; if (st.open === key) st.open = null; st.again = true; if (JP.redraw) JP.redraw(); return; }   // the page was read again meanwhile, perhaps before this ask: read it once more
      var ok = still(key); mine.busy = false; if (mine.open === key) mine.open = null; mine.rows.unshift(a); redraw(); land(key, ok); follow(ctx, redraw, a);   // another step's form opened meanwhile stays
    }, function (e) {
      var ok = still(key); st.busy = false; st.msg[key] = D().said(e); st.refused = { key: key, name: gid && (task(ctx, gid) || {}).name || '' };
      if (st !== mine) { if (JP.redraw) JP.redraw(); return; }   // the page was read again meanwhile: said there
      redraw(); land(key, ok);
    });
  }

  function wire(card, ctx, redraw, show) {
    if (!able(ctx)) return;
    showStep = show;
    var $ = function (s) { return global.document.querySelector('#schedCard ' + s); };
    // what is typed is kept as it is typed: a redraw draws it again
    [['#dvStart', 'start'], ['#dvDue', 'due'], ['#dvName', 'name'], ['#dvPlace', 'place']].forEach(function (x) {
      var el = $(x[0]), key = st.open; if (!el) return;
      var keep = function () {
        var old = $('.dv-form [role="alert"]'); if (old) { delete st.msg[key]; old.remove(); }   // it was about what stood there before
        asked(key).key = null;   // the question has just gone, whichever box was typed in: its yes goes with it
        if (st.draft[key]) st.draft[key][x[1]] = el.type === 'date' ? D().dateIn(el) : el.value;
      };
      el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', keep);
      el.addEventListener('keyup', function (e) { if (D().emptied(e)) keep(); });
    });
    // read again under an open form: what is typed meanwhile is kept, and Enter doesn't send the browser's own form
    if (st.row !== ctx.row || st.again) { card.querySelectorAll('.dv-form').forEach(function (f) { f.addEventListener('submit', function (e) { e.preventDefault(); }); }); return begin(ctx, redraw); }
    var to = function (s) { var x = $(s); if (!x || x.disabled) x = $('#dvAway') || x; if (x) x.focus(); };   // shut meanwhile, or gone: on from why
    var each = function (s, fn) { card.querySelectorAll(s).forEach(fn); };
    var opener = function (key) { return key === 'add' ? '#dvAdd' : /^house/.test(key) ? '#dvHouse' + key.slice(5) : '[data-date="' + CSS.escape(key) + '"]'; };
    var shut = function () { var key = st.open; unasked(key); st.open = null; delete st.draft[key]; delete st.msg[key]; redraw(); to(opener(key)); };
    var openDates = function (gid, clear) {
      var t = task(ctx, gid); if (!t || locked(gid)) return;
      if (st.open === gid) return shut();
      unasked(st.open); st.open = gid; hush(ctx); delete st.msg[gid];
      unread(ctx, gid);
      show(gid, clear); redraw(); to(t.milestone ? '#dvDue' : '#dvStart');
    };
    each('[data-date]', function (b) { b.addEventListener('click', function () { openDates(b.dataset.date); }); });
    each('[data-date-go]', function (b) { b.addEventListener('click', function () { if (locked(b.dataset.dateGo)) return; unasked(st.open); st.open = null; openDates(b.dataset.dateGo, true); }); });
    each('[data-dv-no]', function (b) { b.addEventListener('click', shut); });
    if ($('#dvAdd')) $('#dvAdd').addEventListener('click', function () { if (st.open === 'add') return shut(); unasked(st.open); st.open = 'add'; hush(ctx); st.draft.add = st.draft.add || {}; delete st.msg.add; redraw(); to('#dvName'); });
    each('[data-house]', function (b) { b.addEventListener('click', function () { unasked(st.open); st.open = 'house' + b.dataset.house; delete st.msg[st.open]; redraw(); to('[data-dv-no]'); }); });
    each('.dv-form', function (f) {
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        var key = st.open, d = st.draft[key] || {};
        if (key === 'add') { var p = places(ctx).filter(function (x) { return x.key === d.place; })[0]; return send(ctx, redraw, key, 'step', null, Object.assign({ name: D().tidy(d.name), start: d.start || null, due: d.due || null }, p ? p.value : {})); }
        if (/^house/.test(key)) return send(ctx, redraw, key, 'house', null, { lot: key.length > 5 ? +key.slice(5) : null });
        var v = { start: d.start || null, due: d.due || null }, seen = st.seen[key];
        if (v.start === seen.start && v.due === seen.due) return shut();
        send(ctx, redraw, key, 'dates', key, v, seen);
      });
    });
  }

  JP.devEdit = { date: date, under: under, addBtn: addBtn, addForm: addForm, house: house, said: said, headNote: headNote, wire: wire };
})(window);
