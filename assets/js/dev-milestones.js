/* ============================================================
   DEVELOPMENT MILESTONES — filled in from the evidence, and the six phases a development moves through
   (new developments, 2026-12; plan docs/superpowers/plans/2026-12-14-0500-new-dev.md, "Definitions").

   Matt, 2026-12-14: milestones fill in automatically, each with where it came from, and he can untick one
   that's wrong. Three sources feed dev_projects.milestones, each in its own helper pass:
     Asana     the 🚧 project's ticks, house and land rows (asana-map.js devHints) → fromHints, batchPassed
     Elliman   the development's units on Elliman (helper/dev-overview.js)        → fromElliman
     SSDG      the South Street folder names (helper/dev-ssdg.js)                  → its own entries
   and merge() puts one source's entries into the stored milestones by these rules:
     - an entry Matt ticked (source 'Matt') or turned down (off) is never changed;
     - a firm date beats an approximate one; at equal accuracy Asana beats Elliman beats SSDG;
     - a pass adds or upgrades where it wins, removes its OWN entry when its evidence has gone,
       and never touches another source's entry.

   An entry:  { done, on, approx?, source, auto: true, evidence, asanaGid? }   (done with no `on`: it happened, and no source gives the day; approx then)
              { done: false, inProgress: true, seen, source, auto: true, evidence }   (no `on`)
              { done: true, on, source: 'Matt', confirmedBy, confirmedAt }            (ticked by hand)
              { done: false, off: true, by, at }                                     (turned down)

     GVC_DEVMS.merge(current, source, entries)       → { milestones, changed: [{ key, was, now }] }
     GVC_DEVMS.fromHints(hints)                      → Asana entries (hints already past the dismissed filter)
     GVC_DEVMS.batchPassed(early, proof)             → { entries, passedGids }
     GVC_DEVMS.asanaEntries(hints, early, proof)     → { entries, passedGids }: both, the better per key
     GVC_DEVMS.fromElliman(units)                    → listedUnits / contractsSales entries
     GVC_DEVMS.canBeLate(row)                        → may a step here be called late? Not on one that isn't active, nor on one whose Asana project was deleted
     GVC_DEVMS.rentWord(units)                       → a rental building in words, "49 homes, 2 for rent"; '' for any other, or with no number of homes known
     GVC_DEVMS.unitsNow(row)                         → overview.units as its facts say now: the count is made each morning, so a number typed since
                                                       is the total at once, and one cleared since leaves no count (null) until the next morning
     GVC_DEVMS.phases(row)                           → [{ key, name, state: 'done'|'progress'|'not', keys }]
     GVC_DEVMS.currentPhase(row)                     → index 0-5, or -1 when nothing is known
     GVC_DEVMS.stageWord(row)                        → 'Selling', 'Not tracked yet', …
     GVC_DEVMS.openIn(tasks, mapped, done)           → { key: latest due day | null }: the milestones Asana still has open, less those also done (D169)
     GVC_DEVMS.nextOf(tasks, mapped, earlyGids)      → { key, name, dueOn } | null (earlyGids: early ticks not trusted)
   row = { slug, milestones, facts: { kind }, overview: { units } } (a full row or tv_board's reduced one).

   Loads in the browser (window.GVC_DEVMS) and in Node. It requires nothing at load time.
   ============================================================ */
(function (global, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.GVC_DEVMS = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var PHASES = [
    { key: 'land', name: 'Land & plans', keys: ['agreement', 'landClosed', 'architecturals', 'permits'] },
    { key: 'design', name: 'Design', keys: ['renders', 'finishes', 'floorplans', 'branding'] },
    { key: 'launch', name: 'Launch', keys: ['listingAgreement', 'websiteLive', 'launchEvent', 'showingAssets'] },
    { key: 'selling', name: 'Selling', keys: ['listedUnits', 'contractsSales'] },
    { key: 'build', name: 'Build', keys: ['groundbreaking', 'construction', 'tco'] },
    { key: 'done', name: 'Done', keys: ['closedOut'] }
  ];
  // keys that don't hold a phase open, by kind of development
  var OPTIONAL = {
    sfh: ['agreement', 'branding', 'websiteLive', 'launchEvent', 'showingAssets'],
    multi: ['landClosed', 'architecturals', 'permits', 'launchEvent']
  };
  // a unit seen on Elliman proves these happened, and nothing else (Casa sells before it builds)
  var PROOF_KEYS = ['agreement', 'renders', 'floorplans', 'branding', 'listingAgreement', 'websiteLive', 'showingAssets', 'listedUnits'];
  var RANK = { Asana: 3, Elliman: 2, SSDG: 1 };

  var clone = function (x) { return x == null ? x : JSON.parse(JSON.stringify(x)); };
  // equal whatever the key order (stored jsonb comes back sorted)
  function canon(x) {
    if (x == null || typeof x !== 'object') return JSON.stringify(x == null ? null : x);
    if (Array.isArray(x)) return '[' + x.map(canon).join(',') + ']';
    return '{' + Object.keys(x).sort().map(function (k) { return JSON.stringify(k) + ':' + canon(x[k]); }).join(',') + '}';
  }
  var same = function (a, b) { return canon(a) === canon(b); };
  // never changed by a pass: Matt's tick, a turned-down entry, and any entry no pass wrote (no auto: a milestone
  // confirmed before 2026-12, { done, on, asanaGid?, confirmedBy }, is Matt's word too)
  var locked = function (e) { return !!e && (e.source === 'Matt' || !!e.off || !e.auto); };

  // how good an entry is: firm and done > approximate and done > in progress
  function grade(e) { return !e ? 0 : e.done ? (e.approx ? 2 : 3) : e.inProgress ? 1 : 0; }
  // does a beat b? (b is another source's entry)
  function beats(a, b) {
    var ga = grade(a), gb = grade(b);
    if (ga !== gb) return ga > gb;
    return (RANK[a.source] || 0) > (RANK[b.source] || 0);
  }

  function merge(current, source, entries) {
    var out = clone(current || {}) || {}, changed = [], add = entries || {};
    var keys = {};
    Object.keys(out).forEach(function (k) { keys[k] = true; });
    Object.keys(add).forEach(function (k) { keys[k] = true; });
    Object.keys(keys).forEach(function (k) {
      var cur = out[k], e = add[k];
      if (locked(cur)) return;
      if (!e) {
        // this source's own entry whose evidence has gone
        if (cur && cur.auto && cur.source === source) { changed.push({ key: k, was: cur, now: null }); delete out[k]; }
        return;
      }
      var next = Object.assign({}, e, { source: source, auto: true });
      if (!cur || cur.source === source || !cur.auto || beats(next, cur)) {
        if (!same(cur, next)) { changed.push({ key: k, was: cur || null, now: next }); out[k] = next; }
      }
    });
    return { milestones: out, changed: changed };
  }

  function better(a, b) {   // within one source: firm beats approximate, then the earlier day
    if (!b) return a; if (!a) return b;
    if (!!a.approx !== !!b.approx) return a.approx ? b : a;
    return a.on <= b.on ? a : b;
  }

  function fromHints(hints) {
    var out = {};
    (hints || []).forEach(function (h) {
      // a loose task (Creative Requests and the like) only names a topic ("Hyper-links not working on floorplans"): it stays
      // a suggestion on the Errors page and never ticks a milestone by itself (Matt's board, 2026-12-14)
      if (!h || !h.key || !h.date || h.rule === 'loose') return;
      var e = { done: true, on: h.date, source: 'Asana', auto: true, evidence: h.asanaGid || null, asanaGid: h.asanaGid || null };
      if (h.approx) e.approx = true;
      if (h.source) e.note = h.source;
      out[h.key] = better(e, out[h.key]);
    });
    return out;
  }

  function batchPassed(early, proof) {
    var entries = {}, passedGids = [];
    if (!proof) return { entries: entries, passedGids: passedGids };
    (early || []).forEach(function (t) {
      if (!t || !t.key || PROOF_KEYS.indexOf(t.key) === -1 || !t.tickedOn) return;
      passedGids.push(t.gid);
      var e = { done: true, on: t.tickedOn, approx: true, rule: 'batch-passed', source: 'Asana', auto: true, evidence: t.gid, asanaGid: t.gid };
      if (t.name) e.note = t.name;
      entries[t.key] = better(e, entries[t.key]);
    });
    return { entries: entries, passedGids: passedGids };
  }

  function asanaEntries(hints, early, proof) {
    var a = fromHints(hints), b = batchPassed(early, proof), out = {};
    Object.keys(a).concat(Object.keys(b.entries)).forEach(function (k) { out[k] = better(a[k], b.entries[k]); });
    return { entries: out, passedGids: b.passedGids };
  }

  function fromElliman(units) {
    var u = units || {}, out = {};
    // done with no day when Elliman only shows that it happened; approx, so any source with a day wins
    var entry = function (on) { return Object.assign({ done: true, approx: true, source: 'Elliman', auto: true, evidence: 'elliman:units' }, on ? { on: on } : {}); };
    if (u.listedOn || +u.seen > 0) out.listedUnits = entry(u.listedOn);
    if (u.contractOn || (+u.contract || 0) + (+u.sold || 0) > 0) out.contractsSales = entry(u.contractOn);
    return out;
  }

  /* the one answer to "can anything here be late?": only on a development that is active, and not one whose Asana project was deleted (M47: its dates are old).
     Every screen and email asks it before it calls a step late */
  function canBeLate(row) {
    if (!row || row.archived_at || (row.status || 'active') !== 'active') return false;
    return !(row.gone === true || ((row.match || {}).list || []).some(function (m) { return m && m.code === 'M47' && m.values && m.values.lost === 'deleted'; }));   // gone: as TJ's page is told it (site_board)
  }

  function kindOf(row) { var k = row && row.facts && row.facts.kind; return k === 'sfh' ? 'sfh' : 'multi'; }
  var isDone = function (e) { return !!(e && e.done && !e.off); };
  var started = function (e) { return !!(e && !e.off && (e.done || e.inProgress)); };

  function unitsNow(row) {
    var u = (row && row.overview && row.overview.units) || null, f = (row && row.facts) || {}, n = Number(f.units), own = u && u.own;
    if (!u && f.kind === 'sfh' && (f.homes === 1 || f.homes === 2)) return { total: f.homes, seen: 0, listed: 0, contract: 0, sold: 0, offElliman: f.homes, left: f.homes };   // started from the form since the morning's count
    if (!u) return null;
    if (own) {   // new houses Elliman doesn't show, by their own stage
      u = Object.assign({}, u, { listed: (+u.listed || 0) + (+own.listed || 0), contract: (+u.contract || 0) + (+own.contract || 0), sold: (+u.sold || 0) + (+own.sold || 0) });
      u.left = Math.max(0, (+u.total || 0) - u.contract - u.sold);
    }
    if (n > 0 && Math.floor(n) === n) {
      if (n === +u.total) return u;
      return Object.assign({}, u, { total: n, left: Math.max(0, n - (+u.contract || 0) - (+u.sold || 0)), offElliman: Math.max(0, n - (+u.seen || 0)) });
    }
    return u.typed && f.sources ? null : u;   // (the office screens' short rows have no facts but the kind: their count stands)
  }

  /* a rental building: how many homes, and how many are for rent. The ones with no listing may well be rented, so none is ever called left */
  function rentWord(u) {
    if (!u || !u.rental || !(+u.total > 0)) return '';
    return u.total + (+u.total === 1 ? ' home' : ' homes') + (+u.rental.rent > 0 ? ', ' + u.rental.rent + ' for rent' : '');
  }

  function phases(row) {
    var ms = (row && row.milestones) || {}, opt = OPTIONAL[kindOf(row)];
    var u = unitsNow(row) || {};
    var total = +u.total || 0, gone = (+u.contract || 0) + (+u.sold || 0);
    if (row && row.status === 'finished') return PHASES.map(function (p) { return { key: p.key, name: p.name, state: 'done', keys: p.keys.slice() }; });   // finished is finished, whatever was never ticked on the way
    return PHASES.map(function (p) {
      var req = p.keys.filter(function (k) { return opt.indexOf(k) === -1; });
      var done, prog = p.keys.some(function (k) { return started(ms[k]); });
      if (p.key === 'selling') {
        // with no total, Elliman's own word only says that selling has begun
        done = total > 0 ? total - gone <= 0 : isDone(ms.contractsSales) && ms.contractsSales.source !== 'Elliman';
        prog = prog || gone > 0;
      } else {
        done = req.length ? req.every(function (k) { return isDone(ms[k]); }) : p.keys.some(function (k) { return isDone(ms[k]); });
      }
      return { key: p.key, name: p.name, state: done ? 'done' : prog ? 'progress' : 'not', keys: p.keys.slice() };
    });
  }

  function anyEntry(row) {
    var ms = (row && row.milestones) || {};
    return Object.keys(ms).some(function (k) { return started(ms[k]); });
  }

  // the furthest phase with something done or under way: one old blank must not hold a house being built at "Design".
  // Once that phase is all done, the one after it; Done only when the job is closed out.
  function currentPhase(row) {
    if (row && row.status === 'finished') return PHASES.length - 1;   // marked Finished by Matt: whatever step was never filled in
    if (!anyEntry(row)) return -1;
    if (isDone(((row && row.milestones) || {}).closedOut)) return PHASES.length - 1;
    var ps = phases(row);
    if (kindOf(row) === 'multi' && ps[3].state === 'progress') return 3;   // a building with homes left is Selling, even while it is built
    for (var i = PHASES.length - 2; i > 0 && ps[i].state === 'not'; i--) { /* back to one that has begun */ }
    return ps[i].state === 'done' && i < PHASES.length - 2 ? i + 1 : i;
  }

  function stageWord(row) { var i = currentPhase(row); return i < 0 ? 'Not tracked yet' : PHASES[i].name; }

  // asana-map's next. earlyGids = the early batch ticks still NOT trusted (res.early minus the passed gids):
  // those count as open; every other ticked task is done
  function openIn(tasks, mapped, done) {
    var out = {};
    (tasks || []).forEach(function (t) {
      var k = (mapped || {})[t.gid], due = t.dueOn ? String(t.dueOn).slice(0, 10) : null;
      if (!k || t.completed || (done && done[k]) || /\(if applicable\)/i.test(t.name || '')) return;
      if (!(k in out) || (due && (!out[k] || due > out[k]))) out[k] = due;
    });
    return out;
  }

  function nextOf(tasks, mapped, earlyGids) {
    var early = {}, next = null, m = mapped || {};
    (earlyGids || []).forEach(function (g) { early[g] = true; });
    (tasks || []).forEach(function (t) {
      if ((t.completed && !early[t.gid]) || !m[t.gid] || !t.dueOn) return;
      var due = String(t.dueOn).slice(0, 10);
      if (!next || due < next.dueOn) next = { key: m[t.gid], name: t.name, dueOn: due };
    });
    return next;
  }

  return { PHASES: PHASES, OPTIONAL: OPTIONAL, PROOF_KEYS: PROOF_KEYS, merge: merge, fromHints: fromHints, batchPassed: batchPassed,
    asanaEntries: asanaEntries, fromElliman: fromElliman, unitsNow: unitsNow, rentWord: rentWord, canBeLate: canBeLate, phases: phases, currentPhase: currentPhase, stageWord: stageWord,
    openIn: openIn, nextOf: nextOf, kindOf: kindOf };
});
