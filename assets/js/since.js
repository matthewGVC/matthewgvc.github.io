/* ============================================================
   SINCE YOU LAST LOOKED (stage R4) — the Overview's few sentences about what
   changed on the listings, and the developments, a person answers for.

   Why this file never reads a row's note or its values: they hold prices, people's names and
   addresses. A row gives its listing, its time, its field and its source, and whether it had a
   value before; the sentences are built from those alone.

   Pure: no page, no network. The Overview hands it the change rows it has
   already read and the listings this person may see (who-sees.js decides
   those); `node scripts/test-since.js` checks it.

     GVC_SINCE.start(o)   o = { local, session, email, now, preview }
                          → { from }  when this tab's window starts (ms).
                          The browser keeps one time per person, the last look
                          (local, `gvc.since.<email>`), and this tab's window
                          start (session, `gvc.since.from.<email>`), so the lines
                          hold still while the tab lives and move on the next
                          visit. A preview (the owner's View as), or storage
                          that throws, is the last 7 days with nothing kept.
     GVC_SINCE.span(from, now, changes)
                          → { from, kind, days }  the window really used:
                          never more than 7 days ('week'), and never further
                          back than the oldest row of a full read ('cut');
                          otherwise 'since'.
     GVC_SINCE.when(span, now) → 'since yesterday', 'since Tuesday', 'in the last 7 days' ...
     GVC_SINCE.heading(span, now) → { title, span }  the block's heading, told honestly: 'In the last 7 days'
                          (a first visit or a capped window) or 'In the last 3 days' (a window the read cut
                          short) with no span; otherwise 'Since you last looked' and the span 'since Tuesday'.
     GVC_SINCE.lines(o)   o = { jobs, asana, changes, from, now, stageWord, dateKeys, factNames }
                          jobs: the built listings ({ id, name, href, stage, kind, createdAt });
                          asana: { id: the listing's raw asana object } (why it is off the market).
                          → [{ id, name, href, text, at }] newest first, one line a listing.
                          `text` is the sentence without the name; it never holds a figure or a person.
     GVC_SINCE.devLines(o)  o = { devs, changes, from, now, phaseOf, labels, dateKeys, factNames }
                          devs: the developments ({ id, name, href, live, row: { slug, status, milestones, facts, overview },
                          homes: [{ id, createdAt }] the homes folded into it, D169 });
                          phaseOf(row): its phase in words, null when nothing is known; labels: { milestone key: its name }.
                          → the same lines, one a development: a milestone ticked off, a phase moved, a completion date, a
                          detail, new on the board, finished, and what changed on a home folded into it (never its stage).
                          A tick is news only when a person made it, or the day it happened is within 30 days before
                          the row: a late fill of an old day says nothing.
     GVC_SINCE.byTime(a, b)  the order both kinds of line are drawn in, newest first.
     GVC_SINCE.fold(lines) → { top, rest, over }  three lines, then up to seventeen more behind
                          the fold (only when two or more would be hidden: one extra is just shown);
                          over = there were more than twenty.

   What a change row gives: its listing, its time, its field and its source; for a stage row the
   two stage words; and for every row whether there was a value before. Nothing else of a row is
   ever read: the other values and the free-text column hold prices, names and addresses.
   A development's own rows give two values more, only to be compared, never shown: a milestone entry
   (is it done, its day, its source) against the development's milestones now, and a fact against its
   completion date now. Neither row says which milestone or fact it is, except in the text that is never read.
   ============================================================ */
(function (global, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.GVC_SINCE = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var DAY = 864e5, WEEK = 7 * DAY;
  var FULL = 2000;            // the Overview's read of the newest change rows; a read this long may have left older rows behind
  var TOP = 3, MOST = 20;
  var DROP_SOURCE = { seed: 1, match: 1, folder: 1, doc: 1 };
  var STAGE_SOURCE = { Asana: 1, DE: 1, Matt: 1 };   // a stage row from anywhere else is a backfill
  var WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  function ms(v) { var t = typeof v === 'number' ? v : Date.parse(v); return isFinite(t) ? t : null; }
  function has(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }

  /* ---------- the window ---------- */
  function keyOf(email) { return String(email || '').toLowerCase(); }
  function start(o) {
    o = o || {};
    var now = ms(o.now) || Date.now(), week = { from: now - WEEK };
    var who = keyOf(o.email);
    if (o.preview || !who) return week;
    var LAST = 'gvc.since.' + who, FROM = 'gvc.since.from.' + who;
    try {
      var held = Number(o.session.getItem(FROM));
      if (held > 0 && held <= now) return { from: held };
      var last = Number(o.local.getItem(LAST));
      var from = last > 0 && last <= now ? last : now - WEEK;
      o.session.setItem(FROM, String(from));
      o.local.setItem(LAST, String(now));
      return { from: from };
    } catch (e) { return week; }
  }

  function span(from, now, changes) {
    now = ms(now) || Date.now();
    var f = ms(from), kind = 'since';
    if (f === null || f <= now - WEEK) { f = now - WEEK; kind = 'week'; }
    if (changes && changes.length >= FULL) {
      var oldest = null;
      changes.forEach(function (c) { var t = c && ms(c.at); if (t !== null && (oldest === null || t < oldest)) oldest = t; });
      if (oldest !== null && oldest > f) { f = Math.min(oldest, now); kind = 'cut'; }
    }
    return { from: f, kind: kind, days: Math.max(1, Math.ceil((now - f) / DAY)) };
  }

  function when(sp, now) {
    now = ms(now) || Date.now();
    if (sp.kind === 'week') return 'in the last 7 days';
    if (sp.kind === 'cut') return sp.days === 1 ? 'in the last day' : 'in the last ' + sp.days + ' days';
    // the browser's own clock and time zone: whole calendar days between the window's start and today
    var a = new Date(sp.from), b = new Date(now);
    var back = Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / DAY);
    if (back <= 0) return 'since earlier today';
    if (back === 1) return 'since yesterday';
    if (back <= 6) return 'since ' + WEEKDAY[a.getDay()];
    return 'in the last 7 days';
  }

  /* ---------- one change row, cut to what may be read ---------- */
  function kindOf(field, o) {
    if (field === 'stage') return 'stage';
    if (field === 'price' || field === 'rent') return 'price';
    if (field.indexOf('piece:') === 0) return 'piece';
    if (field === 'agentIds') return 'agents';
    if (field === 'suggestedAgentIds') return null;   // Asana's guess earns no words
    if (has(o.dateKeys, field)) return 'date';
    if (has(o.factNames, field)) return 'detail';
    return null;
  }
  function read(c, o) {
    if (!c || !c.property_id || !c.field || typeof c.field !== 'string') return null;
    if (has(DROP_SOURCE, c.source)) return null;
    var at = ms(c.at);
    if (at === null || at < o.from || at > o.now) return null;
    var kind = kindOf(c.field, o);
    if (!kind) return null;
    var first = c.old_value === null || c.old_value === undefined;   // a first sighting from a sync, not a change
    if (first && kind !== 'piece') return null;
    var row = { id: c.property_id, at: at, field: c.field, kind: kind };
    if (kind === 'stage') {
      if (!has(STAGE_SOURCE, c.source) || !c.new_value) return null;
      row.was = String(c.old_value);
    }
    return row;
  }

  function set(list) { var m = {}; (list || []).forEach(function (k) { m[k] = true; }); return m; }
  function count(n, one, many) { return n === 1 ? one : n + ' ' + many; }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function join(parts) { return parts.length < 2 ? parts.join('') : parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1]; }

  /* the kinds in the order they lead a line. A lead is a sentence after the name; a tail is a noun phrase for "... also changed."
     (a piece is never in a tail: it has a sentence of its own) */
  var ORDER = ['stage', 'price', 'piece', 'agents', 'date', 'detail'];
  function lead(kind, g) {
    var n = g.n[kind];
    if (kind === 'stage') return 'moved to ' + g.stage + '.';
    if (kind === 'price') return 'the ' + (g.rentOnly ? 'rent' : 'price') + ' changed.';
    if (kind === 'piece') return n === 1 ? 'has a new piece ready.' : 'has ' + n + ' new pieces ready.';
    if (kind === 'agents') return 'has new agents.';
    if (kind === 'date') return n === 1 ? 'had a date change.' : 'had ' + n + ' date changes.';
    return n === 1 ? 'had 1 detail updated.' : 'had ' + n + ' details updated.';
  }
  function tail(kind, g) {
    var n = g.n[kind];
    if (kind === 'price') return g.rentOnly ? 'rent' : 'price';
    if (kind === 'agents') return 'agents';
    if (kind === 'date') return count(n, 'a date', 'dates');
    return n === 1 ? '1 detail' : n + ' details';
  }

  function byTime(a, b) { return (b.at - a.at) || (String(a.name) < String(b.name) ? -1 : 1); }

  /* ---------- developments ---------- */
  var LATE = 30 * DAY;
  function canon(x) {   // equal whatever the key order: stored jsonb comes back sorted
    if (x === null || x === undefined || typeof x !== 'object') return JSON.stringify(x === undefined ? null : x);
    if (Array.isArray(x)) return '[' + x.map(canon).join(',') + ']';
    return '{' + Object.keys(x).sort().map(function (k) { return JSON.stringify(k) + ':' + canon(x[k]); }).join(',') + '}';
  }
  function gist(e) { return e && e.done ? [e.on, e.source].join('|') : ''; }
  /* what a value was before the window: back from a row, through the older rows that led to it (each one goes in `via`). An empty value
     says nothing about which milestone or fact the older row was, so it is followed only when that row took out this same value: removed, then put back */
  function before(r, rows, via) {
    var was = r.old_value, i = rows.indexOf(r);
    var alike = function (a, b) { return canon(a) === canon(b) || (!!gist(a) && gist(a) === gist(b)); };
    while (i-- > 0) if (canon(rows[i].new_value) === canon(was) && (canon(was) !== 'null' || alike(rows[i].old_value, r.new_value))) { was = rows[i].old_value; if (via) via.push(rows[i]); }
    return was === undefined ? null : was;
  }
  /* the milestones ticked off in the window: [{ key, at, was }]. A row is a milestone's when its entry is the one held now; an entry whose
     evidence was reworded since has the same day and source, which counts only when one milestone alone has them and no later row replaced it. */
  function ticked(ms1, rows) {
    var keys = Object.keys(ms1 || {}).filter(function (k) { return ms1[k] && ms1[k].done; }), got = {};
    rows.forEach(function (r, i) {
      var now = r.new_value;
      if (!now || !now.done) return;
      var hit = keys.filter(function (k) { return canon(ms1[k]) === canon(now); });
      if (!hit.length && !rows.slice(i + 1).some(function (x) { return canon(x.old_value) === canon(now); })) hit = keys.filter(function (k) { return gist(ms1[k]) === gist(now); });
      if (hit.length !== 1) return;
      var was = before(r, rows), at = ms(r.at), on = ms(now.on);
      if (was && was.done) return;
      if (now.source !== 'Matt' && (on === null || on < at - LATE)) return;
      got[hit[0]] = { key: hit[0], at: at, was: was };
    });
    return Object.keys(got).map(function (k) { return got[k]; });
  }

  var DEV_ORDER = ['phase', 'done', 'completion', 'price', 'piece', 'agents', 'date', 'detail'];
  function devLines(o) {
    o = o || {};
    var now = ms(o.now) || Date.now(), from = ms(o.from);
    if (from === null) from = now - WEEK;
    var cut = { from: from, now: now, dateKeys: Array.isArray(o.dateKeys) ? set(o.dateKeys) : o.dateKeys || {}, factNames: Array.isArray(o.factNames) ? set(o.factNames) : o.factNames || {} };
    var labels = o.labels || {}, out = [], own = {}, homes = {}, homeRows = {};
    (o.devs || []).forEach(function (d) {
      if (!d || !d.id) return;
      own[d.id] = []; homeRows[d.id] = [];
      (d.homes || []).forEach(function (h) {
        var made = ms(h.createdAt);
        if (!(made !== null && made >= from)) homes[h.id] = d.id;   // a home made in the window: its first sync's rows are not changes
      });
    });
    (o.changes || []).forEach(function (c) {
      if (!c) return;
      if (c.property_id && has(homes, c.property_id)) {
        var r = read(c, cut);
        if (r && r.kind !== 'stage') homeRows[homes[c.property_id]].push(r);
        return;
      }
      var at = ms(c.at);
      if (!c.dev_project_id || !has(own, c.dev_project_id) || at === null || at < from || at > now) return;
      // South Street's folder is a source of milestones; every other quiet source stays quiet
      if (has(DROP_SOURCE, c.source) && !(c.source === 'folder' && c.field === 'milestones')) return;
      if (['milestones', 'facts', 'status', 'created'].indexOf(c.field) !== -1) own[c.dev_project_id].push(c);
    });
    (o.devs || []).forEach(function (d) {
      if (!d || !d.id) return;
      var row = d.row || {}, rows = own[d.id].sort(function (a, b) { return ms(a.at) - ms(b.at); });
      var of = function (f) { return rows.filter(function (r) { return r.field === f; }); };
      var say = function (text, at) { out.push({ id: d.id, name: d.name, href: d.href, text: text, at: at }); };
      var last = of('status').pop();
      if (row.status === 'finished') { if (last && last.new_value === 'finished') say('is finished.', ms(last.at)); return; }
      if (!d.live) return;
      var made = of('created')[0];
      if (made) { say('is new on the board.', ms(made.at)); return; }

      var g = { n: {}, at: {}, rentOnly: false }, seen = {}, price = false;
      var add = function (kind, at, n) { g.n[kind] = (g.n[kind] || 0) + (n || 1); if (!g.at[kind] || at > g.at[kind]) g.at[kind] = at; };
      // the milestones, and the phase they leave it in against the one before them
      var hits = ticked(row.milestones, of('milestones')).sort(function (a, b) { return a.at - b.at; }), names = '', phase = '';
      if (hits.length) {
        hits.forEach(function (h) { add('done', h.at); });
        names = hits.length > 2 ? hits.length + ' milestones' : join(hits.map(function (h) { return labels[h.key] || '1 milestone'; }));
        if (o.phaseOf) {
          var was = Object.assign({}, row.milestones);
          hits.forEach(function (h) { if (h.was) was[h.key] = h.was; else delete was[h.key]; });
          phase = o.phaseOf(row);
          var old = o.phaseOf(Object.assign({}, row, { milestones: was }));
          if (phase && old && phase !== old) add('phase', g.at.done);   // from nothing known to a phase is not a move
        }
      }
      // the facts: the completion date is the one that can be told apart, by its value now
      var facts = of('facts'), done1 = (row.facts || {}).completion, end = null, first = false;
      facts.forEach(function (r) { if (done1 && r.new_value === done1) end = r; });
      if (end) {
        var via = [end], held = before(end, facts, via);
        facts = facts.filter(function (r) { return via.indexOf(r) === -1; });
        first = !held;
        if (held !== done1) add('completion', ms(end.at));
      }
      facts.forEach(function (r) { add('detail', ms(r.at)); });
      var loose = facts.length > 1;   // the rows don't say which fact, so two may be one fact twice
      homeRows[d.id].forEach(function (r) {
        var k = r.id + ' ' + r.field;
        if (seen[k]) { if (r.at > g.at[r.kind]) g.at[r.kind] = r.at; return; }
        seen[k] = true; add(r.kind, r.at);
        if (r.field === 'price') price = true;
      });
      if (g.n.price) { g.n.price = 1; g.rentOnly = !price; }

      var kinds = DEV_ORDER.filter(function (k) { return g.n[k]; });
      if (!kinds.length) return;
      var head = kinds[0], rest = kinds.slice(1), text;
      if (head === 'phase') text = 'moved to ' + phase + '.';
      else if (head === 'done') text = 'ticked off ' + names + '.';
      else if (head === 'completion') text = first ? 'has a completion date.' : 'has a new completion date.';
      else text = head === 'detail' && loose ? 'had details updated.' : lead(head, g);
      if (rest.indexOf('done') !== -1) text += ' ' + cap(names) + ' also ticked off.';
      var plain = rest.filter(function (k) { return k !== 'piece' && k !== 'done'; });
      if (plain.length) text += ' ' + cap(join(plain.map(function (k) { return k === 'completion' ? 'the completion date' : k === 'detail' && loose ? 'details' : tail(k, g); }))) + ' also changed.';
      if (rest.indexOf('piece') !== -1) text += g.n.piece === 1 ? ' A new piece is also ready.' : ' ' + g.n.piece + ' new pieces are also ready.';
      say(text, g.at[head]);
    });
    return out.sort(byTime);
  }

  function heading(sp, now) {
    var w = when(sp, now);
    if (w.indexOf('since') === 0) return { title: 'Since you last looked', span: w };
    return { title: cap(w), span: '' };
  }

  function lines(o) {
    o = o || {};
    var now = ms(o.now) || Date.now(), from = ms(o.from);
    if (from === null) from = now - WEEK;
    var cut = { from: from, now: now, dateKeys: Array.isArray(o.dateKeys) ? set(o.dateKeys) : o.dateKeys || {}, factNames: Array.isArray(o.factNames) ? set(o.factNames) : o.factNames || {} };
    var stageWord = o.stageWord || function (s) { return s; };
    var jobs = {}, fresh = {};
    (o.jobs || []).forEach(function (j) {
      if (!j || !j.id) return;
      jobs[j.id] = j;
      var made = ms(j.createdAt);
      if (made !== null && made >= from && made <= now) fresh[j.id] = made;
    });
    var by = {};
    (o.changes || []).forEach(function (c) {
      var r = read(c, cut);
      if (!r || !has(jobs, r.id) || has(fresh, r.id)) return;   // a listing new to the board: its first sync's rows are not changes
      (by[r.id] = by[r.id] || []).push(r);
    });
    var out = [];
    Object.keys(fresh).forEach(function (id) {
      out.push({ id: id, name: jobs[id].name, href: jobs[id].href, text: 'is new on the board.', at: fresh[id] });
    });
    Object.keys(by).forEach(function (id) {
      var j = jobs[id], g = { n: {}, at: {}, stage: '' }, seen = {}, firstMove = null, fields = {};
      by[id].forEach(function (r) {
        if (r.kind === 'stage') { if (!firstMove || r.at < firstMove.at) firstMove = r; }
        // a field that changed twice is one detail, one date, one piece
        else if (!seen[r.field]) { seen[r.field] = true; g.n[r.kind] = (g.n[r.kind] || 0) + 1; fields[r.field] = true; }
        if (!g.at[r.kind] || r.at > g.at[r.kind]) g.at[r.kind] = r.at;
      });
      // a move there and back is no line: the stage before the window's first move is the stage now
      if (firstMove && firstMove.was !== String(j.stage)) { g.n.stage = 1; g.stage = stageWord(j.stage, j.kind, (o.asana || {})[id]); }
      if (g.n.price) { g.n.price = 1; g.rentOnly = !fields.price; }
      var has1 = ORDER.filter(function (k) { return g.n[k]; });
      if (!has1.length) return;
      var rest = has1.slice(1), text = lead(has1[0], g);
      var plain = rest.filter(function (k) { return k !== 'piece'; });
      if (plain.length) text += ' ' + cap(join(plain.map(function (k) { return tail(k, g); }))) + ' also changed.';
      if (rest.indexOf('piece') !== -1) text += g.n.piece === 1 ? ' A new piece is also ready.' : ' ' + g.n.piece + ' new pieces are also ready.';
      out.push({ id: id, name: j.name, href: j.href, text: text, at: g.at[has1[0]] });
    });
    return out.sort(byTime);
  }

  function fold(list) {
    list = list || [];
    // one line over the top is shown, not folded: a control for a single line is more than the line
    if (list.length <= TOP + 1) return { top: list.slice(), rest: [], over: false };
    return { top: list.slice(0, TOP), rest: list.slice(TOP, MOST), over: list.length > MOST };
  }

  return { start: start, span: span, when: when, heading: heading, lines: lines, devLines: devLines, byTime: byTime, fold: fold, TOP: TOP, MOST: MOST, FULL: FULL };
});
