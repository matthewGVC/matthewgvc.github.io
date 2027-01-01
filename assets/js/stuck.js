/* ============================================================
   GVC_STUCK: a quiet word on a job that hasn't moved. Pure: it reads nothing and draws nothing.
   Matt, 2026-12-22: 60 days in Prep, 90 Active with no price or stage change, 30 for a pitch, 60 for a
   development; "not an error, just a flag or something". So it is never an Errors line and never counted.

     GVC_STUCK.moves(rows, stageRows)
         → what `of` needs from the change log. rows: the newest price changes and notes, newest first
           ({ property_id, pitch_id, at, field, old_value }), LIMIT at most; stageRows: every stage move. null (a read that
           failed) for either means nobody is flagged: a guess would be worse than silence.
     GVC_STUCK.of(job, row, o)
         → { days, text, title } or null. job: a built job (GVC_WS.buildJobs); row: its stored row;
           o = { moves, today: GVC_STUCK.day(now), New York's day as every other day here, units: the ids of a development's listings }.

   A day count is only ever as long as what we know. A listing's clock starts at the newest of: its row, its listing
   date (Active), its last real stage move, its last price change. The workspace has kept price changes since
   LOG_FROM only, so a price that had already moved by then, or that we can't tell about, starts the clock there.
   A row with no old value is a first reading, not a change. A new house's time in Prep starts the day its task left TJ New Dev (asana.leftNewDevAt).
   A development's clock is its last milestone, its last finished step in Asana, or a move on one of its listings; one
   with nothing dated has no clock, and one whose Asana steps haven't been read yet (overview.lastDone) has none either.
   ============================================================ */
(function (global, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory();
  if (node) module.exports = api;
  if (global) global.GVC_STUCK = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';
  var DAYS = { Prep: 60, Live: 90, pitch: 30, development: 60 }, LOG_FROM = '2026-10-21', LIMIT = 1000;
  function WD() { return typeof module === 'object' && module.exports && typeof require === 'function' ? require('./words.js') : window.GVC_WORDS; }   // writes every date

  var NY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });   // made once: making one costs far more than using it
  /* a stored time or date → its day in New York ('2026-12-22'), or null */
  function day(s) {
    if (!s) return null;
    s = String(s);
    if (/^\d{4}-\d\d-\d\d$/.test(s)) return s;
    var t = Date.parse(s);
    if (isNaN(t)) return null;
    return NY.format(t);
  }
  function between(a, b) { return Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5); }
  function words(d) { return WD().date(d, { year: true }); }
  function newest(list, today) { return list.filter(function (d) { return d && d <= today; }).sort().pop() || null; }
  function num(v) { var n = Number(String(v === null || v === undefined ? '' : v).replace(/[^0-9.]/g, '')); return n || null; }
  function empty(v) { return v === null || v === undefined || v === ''; }

  function moves(rows, stageRows) {
    if (!rows || !stageRows) return null;
    var m = { stage: {}, price: {}, note: {}, from: null };
    var put = function (kind, id, at) { var d = day(at); if (id && d && !(m[kind][id] >= d)) m[kind][id] = d; };
    stageRows.forEach(function (c) { if (c && !empty(c.old_value)) put('stage', c.property_id || c.pitch_id, c.at); });
    rows.forEach(function (c) {
      if (!c) return;
      var id = c.property_id || c.pitch_id;
      if (c.field === 'price' || c.field === 'rent') { if (!empty(c.old_value)) put('price', id, c.at); }
      else if (empty(c.field)) put('note', id, c.at);
    });
    // a full page of rows says nothing about the time before its oldest one
    if (rows.length >= LIMIT) m.from = rows.map(function (c) { return day(c.at); }).filter(Boolean).sort()[0] || null;
    return m;
  }

  /* had the price already moved before the log began? true when it had, or when we can't tell */
  function movedBefore(row) {
    var core = row.core || {}, de = row.de || {}, pct = de.priceChangePercent;
    if (typeof pct === 'number' && pct !== 0) return true;
    var first = num(core.originalPrice), now = num(empty(de.price) ? core.price : de.price);
    return first === null || now === null || first !== now;
  }

  /* newest of what is known, so the count is never longer than the truth */
  function listing(j, row, m, today, active) {
    var on = (row.milestones || {}).listedOn, made = day(row.created_at);
    if (!active) return newest([made, m.stage[j.id], day((row.asana || {}).leftNewDevAt)], today);   // Prep counts the time in Prep, whatever its price did
    var start = newest([made, m.stage[j.id], m.price[j.id], m.from], today);
    // Active for longer than the workspace has known it: its own listing date, when the price is known not to have moved
    var listed = day(typeof on === 'string' ? on : on && !on.planned ? on.on : null), real = newest([m.stage[j.id], m.price[j.id], m.from], today);
    var known = made && made > LOG_FROM ? made : LOG_FROM;   // the day we could first have seen its price move
    if (!listed || listed > today) return start && start < known && movedBefore(row) ? known : start;
    if (listed < known && movedBefore(row)) listed = known;
    return newest([listed, real], today);
  }

  function development(j, row, m, today, units) {
    if (j.status !== 'active' || j.archived || j.homesListed) return null;
    var ov = row.overview || {}, ms = row.milestones || {};
    if (row.asana_project_gid && !('lastDone' in ov)) return null;
    var seen = Object.keys(ms).map(function (k) { var e = ms[k] || {}; return e.off ? null : e.done ? day(e.on) : e.inProgress ? day(e.seen) : null; });
    (units || []).forEach(function (id) { seen.push(m.stage[id], m.price[id]); });
    var last = newest(seen.concat([day(ov.lastDone)]), today);
    return last && newest([last, m.from], today);
  }

  function of(j, row, o) {
    o = o || {};
    var m = o.moves, today = o.today;
    if (!j || !row || !m || !today || j.side === 'buy' || j.asanaGone) return null;
    var kind = j.type === 'development' ? 'development' : j.type === 'pitch' ? 'pitch' : j.stage, since = null;
    if (!DAYS.hasOwnProperty(kind) || j.stage === 'Not won' || j.stage === 'Archived') return null;
    if (kind === 'development') since = development(j, row, m, today, o.units);
    else if (kind === 'pitch') since = newest([day(row.created_at), day(j.pitchedOn), m.stage[j.id], m.price[j.id], m.note[j.id], m.from], today);
    else since = listing(j, row, m, today, kind === 'Live');
    if (!since) return null;
    var n = between(since, today);
    if (n < DAYS[kind]) return null;
    return kind === 'Prep' ? { days: n, text: n + ' days in Prep', title: 'In Prep since at least ' + words(since) + '.' }
      : { days: n, text: 'No change in ' + n + ' days', title: (kind === 'Live' ? 'No price or stage change since ' : kind === 'pitch' ? 'No price or stage change and no note since ' : 'No milestone or finished step since ') + words(since) + '.' };
  }

  return { day: day, DAYS: DAYS, LOG_FROM: LOG_FROM, LIMIT: LIMIT, moves: moves, of: of };
});
