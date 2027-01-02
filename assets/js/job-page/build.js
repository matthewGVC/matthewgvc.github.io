/* ============================================================
   JOB PAGE: a development's build (D109–D114).

     GVC_JP.build.steps(ctx)      → how far along it is: steps done, what is late (longest late first) and what is next
     GVC_JP.build.schedule(ctx)   → the Schedule card: what is finished as one shut row, then each phase as a band with its
                                    open steps (name, day, a bar on a month scale); phases that are late or under way start open
     GVC_JP.build.phases(ctx)     → a phone's: the six phases as a list ('' while none has started, and on a computer)
     GVC_JP.build.budget(ctx)     → the Budget card: what is over, spent of the whole, the lines with their meters
     GVC_JP.build.wire(host, ctx) → their controls; host holds #schedHost and #budgetHost

   ctx.sfh: a development that is one house (D141) draws a shorter cut: one "Show late" button in place of the
   schedule's view, phase, status, search and CSV controls, and the payments as a count and a link to the sheet
   instead of the table.

   ctx.row.schedule is the 🚧 project's tasks from Asana (D110); ctx.budget is
   the development's dev_budgets row, or null (none linked, or a sign-in that
   can't read budgets: 0016 lets the team's shared account read them; then the
   Budget card is left out). The owner links the
   pro-forma sheet here: a version-checked write of dev_budgets, then the
   change-log row. Figures and dates come from dev-build.js; all schedule
   dates are Asana's tentative targets.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var B = global.GVC_DEVBUILD;
  var STATUS = { done: 'Done', late: 'Late', soon: 'Due in 14 days', open: 'Open', undated: 'No date' };
  var LINES_SHOWN = 6;   // the Budget card's lines before "All 56 lines"
  // kept across redraws. shut: phase name → folded, once a person has chosen
  var view = { mode: 'gantt', status: 'all', section: '', q: '', shut: {} };
  var FINISHED = '__finished', LOOSE = 3;
  var upgrades = false, linking = false, allLines = false, sheetSay = null, pasted = null;   // pasted: a budget sheet's link, half typed, kept while the page is drawn again

  var plural = function (n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); };
  // a day in this year but half a year away or more says its year: "Jan 13" in December reads as next month
  var day = function (W, s) { var t = W.fmtDay(s), y = String(s || '').slice(0, 4); return t && t.slice(-4) !== y && Math.abs(Date.parse(s) - Date.parse(W.today())) > 180 * 864e5 ? global.GVC_WORDS.date(s, { year: true }) : t; };
  var pctOf = function (a, b) { return b ? Math.round(a / b * 1000) / 10 : null; };
  var meter = function (pct, bad) { return '<span class="meter' + (bad ? ' bad' : '') + '" aria-hidden="true"><i style="width:' + Math.max(0, Math.min(100, pct || 0)).toFixed(1) + '%"></i></span>'; };
  var readable = function (ctx) { return ctx.budget && ctx.budget.budget; };
  var scoped = function (b) { var up = (b.lines || []).some(function (l) { return l.upgrade; }); return B.totals(b, upgrades && up); };

  var PHONE = global.matchMedia ? global.matchMedia('(max-width:720px)') : { matches: false };   // the page redraws when it changes

  /* ---------- how far along it is ---------- */
  /* how late, in the words a person would use: "Yesterday" never, "11 days", "3 weeks", "5 months" */
  function howLate(due, today) {
    var n = Math.round((Date.parse(today) - Date.parse(due)) / 864e5);
    return n < 14 ? plural(n, 'day') : n < 60 ? Math.floor(n / 7) + ' weeks' : Math.floor(n / 30.44) + ' months';
  }
  function when(W, d, today) { return d === today ? 'Today' : global.GVC_WORDS.date(d, { weekday: true, year: d.slice(0, 4) !== today.slice(0, 4) }); }
  /* "Building since Aug 17": the ground broken, else the construction under way; nothing once it has its certificate */
  function since(ctx) {
    var ms = ctx.row.milestones || {}, g = ms.groundbreaking || {}, c = ms.construction || {}, over = ms.tco || {};
    if (over.done && !over.off) return '';
    var on = g.done && !g.off && g.on ? g.on : c.inProgress && !c.off && c.seen ? c.seen : '';
    return on ? 'Building since ' + ctx.W.fmtDay(on) : '';
  }
  /* the day lateness is measured from: nothing is late on a development that is paused, finished or archived, or whose Asana project was deleted (the one rule, GVC_DEVMS.canBeLate) */
  function going(ctx) { return global.GVC_DEVMS.canBeLate(ctx.row); }
  function lateBy(ctx, today) { return going(ctx) ? today : '0001-01-01'; }
  /* what is late and what is ahead, from today; a day that has gone is never ahead, paused or not */
  function ahead(ctx, items, today) { var x = B.lateAndNext(items, today); return going(ctx) ? x : { late: [], ahead: x.ahead, next: x.next }; }
  function stepsHtml(ctx) {
    var W = ctx.W, esc = ctx.esc, j = ctx.job, today = W.today(), items = ctx.row.schedule ? B.workItems(ctx.row.schedule) : null;
    var line = function (t, word, cls) { return '<div class="ln"><b>' + esc(t.name) + '</b><span class="ln-v' + (cls || '') + '">' + esc(word) + '</span></div>'; };
    var card = function (title, body) { return '<div class="card" id="ovCard" data-collapse="off"><div class="card-h"><div><h2>' + esc(title) + '</h2></div><span class="card-n">' + esc(since(ctx)) + '</span></div>' + body + '</div>'; };
    var part = function (title, rows, go) { return '<section><div class="card-h"><h2>' + title + '</h2>' + (go || '') + '</div><div class="ov-set">' + rows + '</div></section>'; };
    if (!items || !items.length) {
      if (PHONE.matches && j.next) return '<div class="ov-ph" id="ovCard">' + part(j.next.overdue ? 'Late' : 'Next', line({ name: j.next.label }, j.next.on ? W.fmtDay(j.next.on) : '', j.next.overdue ? ' late' : '')) + '</div>';
      // no schedule yet: the workspace's own next milestone
      return !j.next ? '' : card(j.next.overdue ? 'Late' : 'Next', '<div>' + line({ name: j.next.label }, j.next.on ? W.fmtDay(j.next.on) : '', j.next.overdue ? ' late' : '') + '</div>');
    }
    // what is behind is late, never next: one rule for every page (dev-build.js lateAndNext)
    var x = ahead(ctx, items, today), late = x.late, done = items.filter(function (t) { return t.completed; }).length;
    if (PHONE.matches) return '<div class="ov-ph" id="ovCard">' + (late.length ? part('Late', late.slice(0, 3).map(function (t) { return line(t, day(W, t.dueOn), ' late'); }).join(''),
      late.length > 3 ? '<button class="linkq" type="button" data-show="late">All ' + late.length + '<span class="sr"> late steps</span></button>' : '') : '') +
      (!x.ahead.length && late.length ? '' : part('Next', x.ahead.slice(0, 3).map(function (t) { return line(t, day(W, t.dueOn)); }).join('') || '<p class="soft">' + (done === items.length ? 'Every step is done' : 'No dates ahead') + '</p>')) + '</div>';
    var next = !x.ahead.length && late.length ? '' : '<div><div class="lab">Next</div>' + (x.ahead.slice(0, 3).map(function (t) { return line(t, when(W, t.dueOn, today)); }).join('') || '<p class="soft">' + (done === items.length ? 'Every step is done' : 'No dates ahead') + '</p>') + '</div>';
    var body = '<div class="ln-2 nx">' + (late.length ? '<div><div class="lab">Late</div>' + late.slice(0, 3).map(function (t) { return line(t, howLate(t.dueOn, today), ' late'); }).join('') +
      (late.length > 3 ? '<button class="linkq" type="button" data-show="late">' + (late.length - 3) + ' more late</button>' : '') + '</div>' : '') + next + '</div>';
    // how far along it is, as a count and a bar, is for the people who run the build (stage 11b); an agent reads what is late and what comes next
    return ctx.slim ? card('Next steps', body) : card(done + ' of ' + items.length + ' steps done', meter(pctOf(done, items.length)) + body);
  }

  /* ---------- Schedule, grouped by phase ---------- */
  function shown(ctx, items, today) {
    var q = view.q.trim().toLowerCase();
    return items.filter(function (t) {
      return (view.status === 'all' || B.statusOf(t, lateBy(ctx, today)) === view.status) && (!view.section || t.section === view.section) &&
        (!q || (t.name + ' ' + (t.parentName || '')).toLowerCase().indexOf(q) !== -1);
    });
  }
  /* rows → [{ phase: name | null, rows }] in the order of each phase's own task in the schedule
     (Asana lists the top tasks before their subtasks); a work item with no parent stands alone, unless its section has many of them */
  function phases(rows, tasks) {
    var pos = {}, out = [], at = {}, loose = {};
    rows.forEach(function (t) { if (!t.parentName && t.section) loose[t.section] = (loose[t.section] || 0) + 1; });
    tasks.forEach(function (t, i) { pos[t.gid] = i; });
    rows.forEach(function (t) {
      var k = t.parentName || null;
      // many steps under no phase of their own read as their section, one band
      if (k == null && loose[t.section] > LOOSE) k = B.sectionLabel(t.section);
      if (k == null) { out.push({ phase: null, rows: [t], at: pos[t.gid] }); return; }
      if (!(k in at)) { at[k] = out.length; out.push({ phase: k, rows: [], at: t.parentGid in pos ? pos[t.parentGid] : pos[t.gid] }); }
      out[at[k]].rows.push(t);
    });
    return out.sort(function (a, b) { return a.at - b.at; });
  }

  /* a finished step marked done in Asana (step-ask.js) */
  function saidOf(ctx) { return (JP.stepAsk ? JP.stepAsk.said(ctx) : '') + edit('said', ctx) + edit('house', ctx); }
  /* what is changed in Asana from here: a step's dates, a new step, a house's own task (dev-edit.js) */
  function edit(part, ctx, t, word) { return JP.devEdit ? JP.devEdit[part](ctx, t, word) : word || ''; }
  function headNote(ctx) { return edit('headNote', ctx) || asks('headNote', ctx); }   // said once, whichever of the two has it
  function asks(part, ctx, t) { return JP.stepAsk ? JP.stepAsk[part](ctx, t) : ''; }

  function gantt(ctx, rows, today) {
    var esc = ctx.esc, W = ctx.W, open = rows.filter(function (t) { return !t.completed; }), last = open.map(function (t) { return t.dueOn || ''; }).sort().pop() || today;
    // from the start of this month to the last day ahead; what began before starts at the left edge, and what was due before has no bar: its day and colour say it
    var t0 = Date.parse(today.slice(0, 8) + '01'), t1 = Math.max(Date.parse(last), Date.parse(today) + 28 * 864e5) + 3 * 864e5, span = t1 - t0;
    var pos = function (d) { return Math.max(0, Math.min(99, (Date.parse(d) - t0) / span * 100)); };
    // a long schedule names its quarters (or half-years), so no two month names ever touch
    var ticks = '', m = new Date(t0), nMo = span / (30.44 * 864e5), every = nMo > 30 ? 6 : nMo > 9 ? 3 : 1, first = true;
    for (; m.getTime() < t0 + span * 0.88; m.setUTCMonth(m.getUTCMonth() + 1)) {
      var mo = m.getUTCMonth();
      if (!first && mo % every) continue;
      if (first && every > 1 && mo % every === every - 1) { first = false; continue; }   // the next name would touch it
      ticks += '<span style="left:' + pos(m.toISOString().slice(0, 10)).toFixed(2) + '%">' + global.GVC_WORDS.MONTHS[mo] + (mo === 0 && every > 1 ? ' ' + m.getUTCFullYear() : '') + '</span>';
      first = false;
    }
    var item = function (t) {
      var s = B.statusOf(t, lateBy(ctx, today)), a = t.startOn || t.dueOn, left = a ? pos(a) : 0, bar = '';
      // the bar's colour is the step's status; what is finished needs none
      if (t.dueOn && s !== 'done' && Date.parse(t.dueOn) >= t0) bar = '<i class="g-bar" style="left:' + left.toFixed(2) + '%;width:max(8px,' + (pos(t.dueOn) - left).toFixed(2) + '%)"></i>';
      var word = t.dueOn ? day(W, t.dueOn) : 'No date', full = (t.startOn ? 'starts ' + day(W, t.startOn) + ', ' : '') + (t.dueOn ? 'due ' + day(W, t.dueOn) : 'no date in Asana') + (s === 'done' ? ', done' : s === 'late' ? ', late' : '');
      return '<div class="g-row s-' + s + '" role="listitem"><div class="g-name">' + asks('mark', ctx, t) + (/^https:\/\//.test(t.link || '') ? '<a href="' + esc(t.link) + '" target="_blank" rel="noopener">' + esc(t.name) + '</a>' : esc(t.name)) +
        '</div><div class="g-due">' + edit('date', ctx, t, esc(word) + (PHONE.matches && s === 'late' ? ', late' : '') + '<span class="sr">, ' + esc(full) + '</span>') + '</div><div class="g-track" title="' + esc(full) + '" aria-hidden="true">' + bar + '</div>' + asks('under', ctx, t) + edit('under', ctx, t) + '</div>';
    };
    var band = function (key, name, word, late, shut, body) {
      return '<div class="g-ph' + (late ? ' late' : '') + '" role="listitem"><button type="button" class="g-tog" data-phase="' + esc(key) + '" aria-expanded="' + !shut + '"><b>' + esc(name) + '</b><span class="' + (late ? 'late' : '') + '">' + esc(word) +
        '</span><i class="ph ph-caret-right ln-go" aria-hidden="true"></i></button></div>' + (shut ? '' : body);
    };
    var filtered = view.status !== 'all' || view.q.trim(), shutOf = function (key, def) { return !filtered && (key in view.shut ? view.shut[key] : def); };   // a filter opens every phase it matches
    var next = ahead(ctx, open, today).next, done = rows.filter(function (t) { return t.completed; });
    var body = phases(open, (ctx.row.schedule || {}).tasks || []).map(function (g) {
      if (g.phase == null) return '<div class="g-one">' + item(g.rows[0]) + '</div>';
      var late = g.rows.filter(function (t) { return B.statusOf(t, lateBy(ctx, today)) === 'late'; }).length, end = g.rows.map(function (t) { return t.dueOn || ''; }).sort().pop();
      var now = g.rows.some(function (t) { return t === next || (t.startOn && t.startOn <= today); });
      var word = late ? late + ' late' : (g.rows.length > 3 || !end ? plural(g.rows.length, 'step') : '') + (end ? (g.rows.length > 3 ? ', due ' : 'due ') + day(W, end) : '');
      return band(g.phase, g.phase, word, late, shutOf(g.phase, !late && !now && !g.rows.some(function (t) { return edit('under', ctx, t) || asks('news', ctx, t); })), g.rows.map(item).join(''));
    }).join('');
    return '<div class="gantt" role="list" aria-label="Schedule, ' + plural(rows.length, 'step') + '">' +
      (open.length ? '<div class="g-head" aria-hidden="true"><span></span><span class="lab">Due</span><div class="g-track">' + (open.every(function (t) { return !t.dueOn || Date.parse(t.dueOn) < t0; }) ? '' : ticks) + '</div></div>' + body : '') +
      // last, so an open step with no phase of its own never sits under the finished ones
      (done.length ? band(FINISHED, 'Finished steps', done.length + ' done', 0, shutOf(FINISHED, !done.some(function (t) { return asks('news', ctx, t); })), done.map(item).join('')) : '') + '</div>';
  }

  function list(ctx, rows, today) {
    var esc = ctx.esc, W = ctx.W, names = {};
    ((ctx.row.schedule || {}).tasks || []).forEach(function (t) { names[t.gid] = t.name; });
    return '<div class="tbl-wrap"><table class="tbl sched"><thead><tr><th>Step</th><th>Start</th><th>Due</th><th>Status</th><th>Waits on</th></tr></thead><tbody>' +
      rows.map(function (t) {
        var s = B.statusOf(t, lateBy(ctx, today));
        var waits = (t.deps || []).map(function (g) { return names[g]; }).filter(Boolean).join(', ');
        // on a phone a row is a block: the name, then its target and status, then the rest (job-dev.css); an empty cell takes no line there
        return '<tr><td><div class="sl-n">' + asks('mark', ctx, t) + '<div>' + esc(t.name) + '<small>' + esc(t.parentName || B.sectionLabel(t.section)) + '</small></div></div></td><td class="m" data-k="Start">' + esc(day(W, t.startOn)) + '</td><td class="m" data-k="Due">' + edit('date', ctx, t, esc(day(W, t.dueOn))) +
          '</td><td><span class="chip s-' + s + '">' + esc(STATUS[s]) + '</span></td><td data-k="Waits on">' + esc(waits) + '</td></tr>' + (function (x) { return x ? '<tr class="dv-tr"><td colspan="5">' + x + '</td></tr>' : ''; })(asks('under', ctx, t) + edit('under', ctx, t));
      }).join('') + '</tbody></table></div>';
  }

  function scheduleHtml(ctx) {
    var esc = ctx.esc, today = ctx.W.today();
    var head = function (n) { return '<div class="card-h"><div><h2>Schedule</h2></div><span class="card-n">' + esc(n) + '</span></div>'; };
    // Make its Asana project (dev-project.js) while there is none
    if (!ctx.row.schedule) return '<div class="card" id="schedCard" data-open>' + head(ctx.row.asana_project_gid ? 'Reading from Asana' : 'No Asana project yet') + (ctx.row.asana_project_gid ? '<p class="soft">It shows after the next Asana read.</p>' : '<div class="ds-in" id="devProjHost"></div>') + edit('house', ctx) + '</div>';
    var items = B.workItems(ctx.row.schedule), all = items.filter(function (t) { return t.completed; }).length;
    if (ctx.sfh) { view.section = ''; view.q = ''; }
    var sections = items.map(function (t) { return t.section; }).filter(function (s, i, a) { return s && a.indexOf(s) === i; });
    if (view.section && sections.indexOf(view.section) === -1) view.section = '';
    var rows = shown(ctx, items, today), filtered = view.status !== 'all' || view.section || view.q.trim() || view.mode === 'list';
    var opt = function (v, label, cur) { return '<option value="' + esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + esc(label) + '</option>'; };
    // a single house has one filter, "Show late" (the steps card may ask for it, and the same button then reads "Show all"); the others open from one quiet link
    var tools = ctx.sfh ? '<div class="sched-f">' + (going(ctx) || view.status !== 'all' ? '<button class="linkq" type="button" id="schedLate" aria-pressed="' + (view.status !== 'all') + '">' + (view.status === 'all' ? 'Show late' : 'Show all') + '</button>' : '') + edit('addBtn', ctx) + '</div>' :
      '<div class="sched-f"><button class="linkq" type="button"' + JP.fold.attrs('sched-tools', filtered) + '>Filter or export</button>' + edit('addBtn', ctx) + '</div>' + JP.fold.panel('sched-tools', '<div class="sched-f"><div class="seg" role="group" aria-label="View">' + ['gantt', 'list'].map(function (m) {
        return '<button type="button" data-view="' + m + '" aria-pressed="' + (view.mode === m) + '">' + (m === 'gantt' ? 'Timeline' : 'List') + '</button>';
      }).join('') + '</div>' +
      (sections.length > 1 ? '<select class="inp" id="schedSec" aria-label="Phase">' + opt('', 'Every phase', view.section) + sections.map(function (s) { return opt(s, B.sectionLabel(s), view.section); }).join('') + '</select>' : '') +
      '<select class="inp" id="schedS" aria-label="Status">' + opt('all', 'Every status', view.status) + Object.keys(STATUS).map(function (k) { return opt(k, STATUS[k], view.status); }).join('') + '</select>' +
      '<input class="inp" type="search" id="schedQ" placeholder="Find a step" aria-label="Find a step" value="' + esc(view.q) + '">' +
      '<button class="b sm" type="button" id="schedCsv">Export CSV</button></div>', filtered);
    // on a phone it starts folded: how far along it is sits in its heading, since when under the page's name (the bar is for the people who run the build)
    if (PHONE.matches) return '<div class="card" id="schedCard"><div class="card-h"><div><h2>Schedule</h2></div><span class="card-n">' + esc(headNote(ctx) + (items.length ? all + ' of ' + items.length + ' done' : (ctx.row.schedule.hid ? 'No steps to show' : 'No steps yet'))) + '</span>' +
      (ctx.slim ? '' : meter(pctOf(all, items.length))) + '</div>' + saidOf(ctx) + tools + edit('addForm', ctx) +
      (rows.length ? (view.mode === 'gantt' ? gantt(ctx, rows, today) : list(ctx, rows, today)) : '<p class="soft">' + (items.length ? 'No step matches.' : (ctx.row.schedule.hid ? 'There are no building steps to show here.' : 'Its Asana project has no steps yet.')) + '</p>') + '</div>';
    return '<div class="card" id="schedCard"' + (ctx.slim || (ctx.see && ctx.see.can('marketingHome')) ? '' : ' data-open') + '>' + head(headNote(ctx) + (items.length ? all + ' of ' + items.length + (ctx.slim ? ' building steps' : '') + ' done' : (ctx.row.schedule.hid ? 'No steps to show' : 'No steps yet'))) + saidOf(ctx) + tools + edit('addForm', ctx) +
      (rows.length ? (view.mode === 'gantt' ? gantt(ctx, rows, today) : list(ctx, rows, today)) : '<p class="soft">' + (items.length ? 'No step matches.' : (ctx.row.schedule.hid ? 'There are no building steps to show here.' : 'Its Asana project has no steps yet.')) + '</p>') + '</div>';
  }

  /* ---------- a phone's phases ---------- */
  function phasesHtml(ctx) {
    var j = ctx.job, esc = ctx.esc, M = global.GVC_DEVMS; if (!PHONE.matches || !M || !j || j.stageIdx < 0) return '';
    return '<div class="card" id="phaseCard" data-collapse="off"><div class="card-h"><h2>' + esc(j.stage) + '</h2></div><ol class="bars" aria-label="Phases">' + M.phases(ctx.row).map(function (p, i) {
      var word = { done: 'Done', progress: 'Under way' }[p.state] || '', now = i === j.stageIdx && p.state !== 'done';
      return '<li class="step ' + (now ? 'cur' : p.state === 'done' ? 'done' : p.state === 'progress' ? 'some' : '') + '"' + (now ? ' aria-current="step"' : '') + '><span>' + esc(p.name) + '</span>' + (word ? '<span class="sw">' + word + '</span>' : '<span class="sr">, not started</span>') + '</li>';
    }).join('') + '</ol></div>';
  }

  /* ---------- Budget: each line's spending against its estimate ---------- */
  function linkForm(ctx, again) {
    var say = sheetSay && sheetSay.id === ctx.row.id ? sheetSay : null, off = say && say.busy ? ' disabled' : '';
    return '<form class="blink" id="budgetLink"><label for="budgetSheet">Pro-forma sheet link</label><div><input class="inp" id="budgetSheet"' + off + ' type="text" inputmode="url" autocomplete="off" required placeholder="https://docs.google.com/spreadsheets/d/…"' +
      ' value="' + ctx.esc(pasted && pasted.id === ctx.row.id ? pasted.v : again ? 'https://docs.google.com/spreadsheets/d/' + ctx.budget.sheet_id + '/edit' : '') + '">' +
      '<button class="b primary sm" type="submit"' + off + '>' + (again ? 'Save' : 'Link sheet') + '</button>' + (again ? '<button class="b sm" type="button" id="budgetCancel"' + off + '>Cancel</button>' : '') + '</div>' +
      '<p class="soft">The sheet must open in Matt\'s Google account. Only its Hard Costs table and its expense tab are read.</p>' +
      '<p class="fmsg" id="budgetMsg" role="alert">' + ctx.esc(say ? say.text : '') + '</p></form>';
  }

  function budgetHtml(ctx) {
    var W = ctx.W, esc = ctx.esc, row = ctx.budget, b = row && row.budget;
    if (!row && !ctx.canEdit) return '';
    var head = function (n, bad) { return '<div class="card-h"><div><h2>Budget</h2></div><span class="card-n' + (bad ? ' late' : '') + '">' + esc(n) + '</span></div>'; };
    if (!row || linking) return '<div class="card" id="budgetCard"' + (row ? ' data-open' : '') + '>' + head(row ? '' : 'No sheet linked') + linkForm(ctx, !!row) + '</div>';
    var sheet = 'https://docs.google.com/spreadsheets/d/' + esc(row.sheet_id) + '/edit';
    // the last line: the ways to the rest, then when the sheet was read
    var foot = function (ways) {
      return '<div class="fk-foot b-foot">' + (ways || '') + (ctx.canEdit ? '<button class="linkq quiet" type="button" id="budgetChange">Change sheet</button>' : '') +
        '<span>' + (row.synced_at ? 'Figures as of ' + esc(W.fmtWhen(row.synced_at)) : 'Linked. It shows here within the hour.') + '</span></div>'; };
    var err = row.error ? '<p class="fw" role="alert">' + esc(row.error) + (b ? ' These are the last figures read.' : '') + '</p>' : '';
    if (!b) return '<div class="card" id="budgetCard" data-open>' + head('No figures yet') + err + foot() + '</div>';
    var hasUp = (b.lines || []).some(function (l) { return l.upgrade; }), t = scoped(b);
    var num = function (v) { return Number(v) || 0; };
    // the lines driving an overrun first, the most over at the top; then the most spent (overhaul 1b)
    var overBy = function (l) { return l.estimate != null ? Math.max(0, num(l.actual) - l.estimate) : 0; };
    var lines = t.lines.slice().sort(function (x, y) { return overBy(y) - overBy(x) || num(y.actual) - num(x.actual) || num(y.estimate) - num(x.estimate); });
    var shownLines = allLines ? lines : lines.slice(0, LINES_SHOWN);
    // where it is heading: what is spent, plus what every line under its estimate still plans
    var heading = t.actual + t.planned, past = heading - t.estimate, overs = lines.filter(function (l) { return overBy(l) > 0; }), overAll = overs.reduce(function (n, l) { return n + overBy(l); }, 0);
    return '<div class="card" id="budgetCard" data-open>' + (overs.length ? head(W.money(overAll) + ' over, ' + plural(overs.length, 'line'), true) : head(t.remaining < 0 ? W.money(-t.remaining) + ' over' : W.money(t.remaining) + ' left', t.remaining < 0)) + err +
      (hasUp ? '<div class="seg b-scope" role="group" aria-label="Budget scope"><button type="button" data-up="0" aria-pressed="' + !upgrades + '">Base build</button>' +
        '<button type="button" data-up="1" aria-pressed="' + upgrades + '">With upgrades</button></div>' : '') +
      '<p class="b-sum"><b>' + esc(W.money(t.actual)) + ' spent</b> of ' + esc(W.money(t.estimate)) + '</p>' +
      '<ul class="blines">' + shownLines.map(function (l) {
        var spent = num(l.actual), left = l.estimate != null ? l.estimate - spent : null, over = left != null && left < 0;
        var fig = over ? W.money(-left) + ' over' : left != null ? (left < 1 ? 'Spent' : spent ? W.money(left) + ' left' : W.money(l.estimate)) : spent ? W.money(spent) + ', no estimate' : 'No estimate';
        var full = l.estimate != null ? W.money(spent) + ' spent of ' + W.money(l.estimate) : '';
        return '<li' + (over ? ' class="over"' : '') + '><div class="bl-t"><span class="bl-n">' + esc(cap(l.name)) + (l.upgrade ? ' <span class="chip">Upgrade</span>' : '') + '</span>' +
          '<span class="bl-f" title="' + esc(full) + '">' + esc(fig) + '</span></div>' + meter(l.estimate ? spent / l.estimate * 100 : 0, over) + '</li>';
      }).join('') + '</ul>' +
      '<div class="fk-foot">' + (lines.length > LINES_SHOWN ? '<button class="linkq" type="button" id="budgetAll" aria-expanded="' + allLines + '">' + (allLines ? 'The top ' + LINES_SHOWN + ' lines' : 'All ' + lines.length + ' lines') + '</button>' : '') +
      '<a class="linkq end" href="' + sheet + '" target="_blank" rel="noopener">Open the budget sheet</a></div>' +
      tail(ctx, b, '<p>Heading for ' + esc(W.money(heading)) + ', ' + esc(Math.abs(past) < 1 ? 'on the budget' : W.money(Math.abs(past)) + (past > 0 ? ' over the budget' : ' under the budget')) + ': ' + esc(W.money(t.actual)) + ' spent and ' + esc(W.money(t.planned)) + ' still planned.</p>', sheet, foot) + '</div>';
  }
  function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }

  /* the quiet line under the lines: where the build is heading (with what the sheet needs looked at), its payments, the sheet's own.
     Each opens under the line; a single house's payments are the sheet's (its Expense_Tracker tab), so they open there */
  function tail(ctx, b, heading, sheet, foot) {
    var W = ctx.W, esc = ctx.esc, a = B.attention(null, b, W.today()), li = [], pays = b.payments || [], miss = pays.filter(function (p) { return !p.receipt; }).length;
    a.noEstimate.forEach(function (o) { li.push(cap(o.name) + ': ' + W.money(o.actual) + ' spent, and the sheet has no estimate.'); });
    if (a.unestimated.length) li.push('No estimate yet: ' + a.unestimated.map(cap).join(', ') + '.');
    if (a.sheetDiff) li.push('The sheet\'s TOTAL row says ' + W.money(a.sheetDiff.sheet) + ' ' + (a.sheetDiff.field === 'actual' ? 'spent' : 'estimated') + '; its lines add up to ' + W.money(a.sheetDiff.sum) + '. This page uses the lines.');
    if (a.missingReceipts) li.push(plural(a.missingReceipts, 'payment') + ' with no receipt linked.');
    var way = function (key, text) { return '<button class="linkq" type="button"' + JP.fold.attrs(key) + '>' + esc(text) + '</button>'; }, n = plural(pays.length, 'payment');
    return foot(way('budget-heading', 'Expected final cost' + (li.length ? ', ' + li.length + ' to check' : '')) +
        (!pays.length ? '' : ctx.sfh ? '<a class="linkq" id="paysLine" href="' + sheet + '" target="_blank" rel="noopener">' + n + (miss ? ', ' + miss + ' with no receipt' : '') + '</a>' : way('budget-pays', n))) +
      JP.fold.panel('budget-heading', heading + (li.length ? '<ul class="at">' + li.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : ''), false, ' class="pays"') +
      (!pays.length || ctx.sfh ? '' : JP.fold.panel('budget-pays', '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Date</th><th>Category</th><th>Vendor</th><th>Description</th><th class="r">Amount</th><th>Receipt</th></tr></thead><tbody>' +
        pays.slice().sort(function (x, y) { return (y.date || '') < (x.date || '') ? -1 : (y.date || '') > (x.date || '') ? 1 : 0; }).map(function (p) {
          return '<tr><td class="m">' + esc(day(W, p.date)) + '</td><td>' + esc(p.category || '') + '</td><td>' + esc(p.vendor || '') + '</td><td>' + esc(p.description || '') +
            '</td><td class="r m">' + esc(W.money(p.amount)) + '</td><td>' + (p.receipt ? 'Yes' : '<span class="miss">Missing</span>') + '</td></tr>';
        }).join('') + '</tbody></table></div>', false, ' class="pays"'));
  }

  /* how saving the sheet's link stands: kept, for the page may be drawn again meanwhile */
  function saySheet(ctx, text, busy) {
    sheetSay = text ? { id: ctx.row.id, text: text, busy: !!busy } : null;
    var m = global.document.getElementById('budgetMsg'); if (m) m.textContent = text;
    [].forEach.call(global.document.querySelectorAll('#budgetLink button,#budgetLink input'), function (b) { b.disabled = !!busy; });
  }

  /* the sheet id from a pasted link (…/spreadsheets/d/<id>/…) or the id itself */
  function sheetIdOf(v) {
    var s = String(v || '').trim(), m = s.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/);
    return m ? m[1] : /^[A-Za-z0-9_-]{20,}$/.test(s) ? s : null;
  }

  function saveSheet(ctx, id) {
    var P = global.GVC_PROPS, r = ctx.row, old = ctx.budget;
    saySheet(ctx, 'Saving…', true);
    var body = { dev_project_id: r.id, sheet_id: id, budget: null, synced_at: null, error: null };
    var req = old ? P.call('/rest/v1/dev_budgets?dev_project_id=eq.' + encodeURIComponent(r.id) + '&version=eq.' + encodeURIComponent(old.version),
      { method: 'PATCH', prefer: 'return=representation', body: JSON.stringify(body) })
      : P.call('/rest/v1/dev_budgets', { method: 'POST', prefer: 'return=representation', body: JSON.stringify(body) });
    return req.then(function (rows) {
      if (!rows || !rows.length) throw new Error('Someone changed this budget meanwhile. Reload the page and try again.');
      linking = false; pasted = null; sheetSay = null;
      return P.call('/rest/v1/changes', { method: 'POST', body: JSON.stringify({ dev_project_id: r.id, field: 'budget_sheet', old_value: old ? old.sheet_id : null,
        new_value: id, note: old ? 'Budget sheet changed.' : 'Budget sheet linked.', source: 'Matt' }) }).then(JP.reload, function (e) {
        return JP.reload().then(function () { var m = global.document.getElementById('actMsg'); if (m) m.textContent = 'Saved, but the change log didn\'t save (' + e.message + ').'; });
      });
    }).catch(function (e) { saySheet(ctx, e.message); });
  }

  function wire(host, ctx) {
    var $ = function (id) { return host.querySelector('#' + id); };
    var keep = function (draw) { var at = JP.held.of(global.document.activeElement); draw(); JP.held.back(at); };   // the focus stays on the control that was used
    // Make its Asana project (dev-project.js) is wired by the page, not here: a card drawn again keeps it, with its form as it stands
    var redrawSchedule = function () { keep(function () { var made = $('devProjHost'); $('schedHost').innerHTML = scheduleHtml(ctx); if (made && $('devProjHost')) $('devProjHost').replaceWith(made); wireSchedule(); }); };
    var redrawBudget = function () { keep(function () { $('budgetHost').innerHTML = budgetHtml(ctx); wireBudget(); }); };

    function wireSchedule() {
      var card = $('schedCard');
      if (!card) return;
      if (JP.devEdit) JP.devEdit.wire(card, ctx, redrawSchedule, function (gid, clear) {   // a step's form is about to open: its phase opens with it
        if (clear) { view.status = 'all'; view.section = ''; view.q = ''; }
        phases(B.workItems(ctx.row.schedule).filter(function (t) { return !t.completed; }), ctx.row.schedule.tasks || []).forEach(function (g) { if (g.phase != null && g.rows.some(function (t) { return t.gid === gid; })) view.shut[g.phase] = false; });
      });
      if (JP.stepAsk && ctx.row.schedule) JP.stepAsk.wire(card, ctx, redrawSchedule);
      card.querySelectorAll('[data-phase]').forEach(function (b) {
        b.addEventListener('click', function () {
          view.shut[b.dataset.phase] = b.getAttribute('aria-expanded') === 'true'; redrawSchedule();
          var again = card.ownerDocument.querySelector('#schedCard [data-phase="' + CSS.escape(b.dataset.phase) + '"]');
          if (again) again.focus();
        });
      });
      if ($('schedLate')) $('schedLate').addEventListener('click', function () { view.status = view.status === 'all' ? 'late' : 'all'; redrawSchedule(); });
      if (!$('schedS')) return;
      card.querySelectorAll('[data-view]').forEach(function (b) { b.addEventListener('click', function () { view.mode = b.dataset.view; redrawSchedule(); }); });
      // a filter used stays in sight, also once nothing is filtered
      $('fold-sched-tools').addEventListener('focusin', function () { JP.fold.set('sched-tools', true); });
      $('schedS').addEventListener('change', function (e) { view.status = e.target.value; redrawSchedule(); });
      if ($('schedSec')) $('schedSec').addEventListener('change', function (e) { view.section = e.target.value; redrawSchedule(); });
      $('schedQ').addEventListener('input', function (e) {
        view.q = e.target.value; redrawSchedule();
        var q = $('schedQ'); q.focus(); q.setSelectionRange(q.value.length, q.value.length);
      });
      $('schedCsv').addEventListener('click', function () {
        var rows = shown(ctx, B.workItems(ctx.row.schedule), ctx.W.today());
        var a = global.document.createElement('a');
        a.href = URL.createObjectURL(new Blob([B.csv(rows)], { type: 'text/csv' }));
        a.download = ctx.job.name + ' schedule.csv';
        a.click();
        URL.revokeObjectURL(a.href);
      });
    }

    function wireBudget() {
      var card = $('budgetCard');
      if (!card) return;
      card.querySelectorAll('[data-up]').forEach(function (b) { b.addEventListener('click', function () { upgrades = b.dataset.up === '1'; redrawBudget(); }); });
      if ($('budgetAll')) $('budgetAll').addEventListener('click', function () { allLines = !allLines; redrawBudget(); });
      if ($('budgetChange')) $('budgetChange').addEventListener('click', function () { linking = true; redrawBudget(); $('budgetSheet').focus(); });
      if ($('budgetCancel')) $('budgetCancel').addEventListener('click', function () { linking = false; pasted = null; sheetSay = null; redrawBudget(); $('budgetChange').focus(); });
      var form = $('budgetLink');
      if (form) $('budgetSheet').addEventListener('input', function (e) { pasted = { id: ctx.row.id, v: e.target.value }; });
      if (form) form.addEventListener('submit', function (e) {
        e.preventDefault();
        var id = sheetIdOf($('budgetSheet').value);
        if (!id) return saySheet(ctx, 'Paste the sheet\'s link from Google Sheets.');
        saveSheet(ctx, id);
      });
    }

    // "8 more late" → the schedule: every phase, those steps, opened and scrolled into view
    if ($('ovHost')) $('ovHost').addEventListener('click', function (e) {
      var b = e.target.closest('[data-show]'), fold = host.querySelector('#schedCard.cz-shut .cz-btn'); if (!b) return;
      if (fold) fold.click();
      view.status = b.dataset.show; view.section = ''; view.q = ''; view.mode = 'gantt';
      redrawSchedule();
      var h = $('schedCard').querySelector('h2'); h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true });   // the keyboard goes where the page goes
      $('schedCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    wireSchedule();
    wireBudget();
  }

  JP.build = { since: since, steps: stepsHtml, schedule: scheduleHtml, phases: phasesHtml, budget: budgetHtml, wire: wire };
})(window);
