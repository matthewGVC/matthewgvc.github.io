/* ============================================================
   THE CALENDAR JOB (stage 10, Task 5): read → group → Claude's verdict (cached) → store.

     const counts = await runCalendar({ cfg, client, cal, ask, second, now?, clock?, budgetMs?, log? })
        cfg     the helper's config (home, anthropicKey…); client: supabase.js's; cal: google.js's createCalendar
        ask     classify.js makeAsk(cfg), or null without the Anthropic key: then the job returns
                { aborted: 'No Anthropic key in the helper config' } and the runner records a failed run
        second  the same for classify.js SECOND_MODEL: an event `ask` calls work is stored only when `second`, shown the event
                and not the first answer, calls it work too (readTwice). Left out only by tests of the rest of the job;
                null (no second reader to be had) aborts the run like a missing key: nothing is stored on one reading
        → { read, asked, work, personal, unsure, removed, waiting }   counts only; one line with these
                goes to the log. Titles never do.

   It runs inside the runner's tick once an hour (Matt, 2026-12-14: "we can even cut it down to once an hour"),
   one job after another with the Asana jobs, so it is bounded: each run stops STARTING new work after 60
   seconds (each event fetched and each Claude call are counted; a read of Google that has already started is
   finished, however long it takes). The limit starts once the stored rows are in hand: on 2026-12-12 reading
   them alone took longer than the limit then in force (10 seconds), so no run ever started any work and the
   calendar stood still without a word. If that read is ever that slow again the log says so, and the run
   still works. What isn't done stays in <home>\\calendar-pending.json (references only), and the next run
   carries on. Google is asked only for what changed since the last read (sync tokens), and only when the
   queue is empty. The queue is worked nearest-first (read.js orderPending), a chunk at a time:
   a chunk's events are fetched from Google FETCH_PARALLEL (6) at a time, and Claude is asked about
   ASK_PARALLEL (4) groups at a time (every ask, notes included, goes through one limiter of 4). Database
   writes stay serial (one at a time, in a chain), so a group's write still comes before it leaves the queue
   or is cached. An unsure answer cached under an older prompt (classify.js PROMPT_VERSION) goes back on the queue at the
   start of a run, from Matt's review list, and is asked again. The first run after start times were added drops the old references (read.js dropUnstarted),
   which forces one full read, and logs one line.

   A group is the unit of work: its copies' references leave the queue once the group is stored or judged,
   and its verdict is remembered (calendar-seen.json) only after the database write succeeded, so a
   crash re-does at most the group in hand. Only work ('yes') is written; personal and unsure never
   are, and only remove a row that already exists (a work event retitled personal leaves the page).
   Copies deleted in Google are removed; a row goes when every copy is gone. After a full read, stored
   copies on that calendar the read didn't return count as deleted too.

   The first run after copies.js learned to join copies by place fits (TIDY) tidies the rows already stored,
   once (tidyStored): rows the rule would have joined become one (a row with feedback survives; two with feedback are
   left apart and counted), the seen cache's copies point at the survivor, and every row's title loses the sync's tags.
   It writes only through the helper's own store and never touches Google. The marker is set when it finishes;
   if the budget runs out or a write fails it carries on at the next run (every step can be done again safely).

   Only the window is worked or stored: 3 months back to 60 days ahead (read.js BACK, AHEAD, heldBack; Matt,
   2026-12-14). Google lists a repeating meeting's dates to 2034 and beyond, and by 2026-12-12 some 9,000 of
   them had been judged and stored, which made reading the stored rows alone longer than a run's limit, so
   the job stopped working. tidyWindow() puts later rows' references back in the queue, held, forgets their
   cached answers and deletes the rows; each comes back, and is asked about again, when it is within 60 days.
   A repeating meeting is asked about once, not once per date (seriesOf, classify.js series): the answer
   for one date serves the others with the same title and place.
   An answer Claude gives that can't be used (declined, cut off, not JSON; classify.js `unusable`) files the
   event as unsure for Matt's list, and unusable notes mean no feedback lines, so one event can't stop the queue.

   Reads Google only through the client it is handed (read-only); this file names no Google address.
   ============================================================ */
'use strict';

const { readChanges, saveRead, loadState, saveState, loadPending, savePending, orderPending, workable, heldBack, dropUnstarted, dropOld, saysNothing, AHEAD, BACK } = require('./read.js');
const { group: groupCopies, planTidy, cleanTitle, instanceKey } = require('./copies.js');
const Usage = require('../usage.js');
const crypto = require('crypto');
const C = require('./classify.js');
const M = require('./match.js');
const Cal = require('./calendars.js');
const Store = require('./store.js');
const Review = require('./review.js');
const { roster, rosterInitials } = require('../roster.js');
const MARKETS = require('../../assets/js/markets.js');

const BUDGET_MS = 60000;
/* What one helper process keeps between runs (o.memo, an object the runner holds): the stored rows and the
   places. Reading every stored row and every place on each one-minute run cost about 11 GB of database
   traffic a day (2026-12-14) on a plan that allows 5 GB a month. The helper is the only writer of
   calendar_events and the store keeps its own rows current as it writes, so they are read when the helper
   starts, once a day after that, and again after any run that failed. Places are read at most once an hour. */
const STORE_MS = 24 * 3600 * 1000, PLACES_MS = 3600 * 1000;
const TIDY = 'join-copies-2';   // the marker in calendar-sync.json that the one-time tidy of stored rows has finished (2: the end time no longer keeps copies apart)
const CHUNK = 48;           // refs taken from the queue each round (extended to keep one start's copies together, up to CHUNK_MAX)
const CHUNK_MAX = 72;
const FETCH_PARALLEL = 6;   // events fetched from Google at once
const CALENDAR_A_DAY = 120;   // the calendar's own share of the 300 questions a day (helper/usage.js): the folder guesses always have the rest
const SECOND_TRIES = 3;     // slow second readings, one a run, before the event is left unsure
const ASK_PARALLEL = 4;     // Claude calls in flight at once

/* run fn over items with at most `n` in flight; the first error stops new work and is thrown once the rest settle */
async function pool(items, n, fn) {
  let next = 0, failed = null;
  const worker = async () => {
    while (!failed && next < items.length) {
      const i = next++;
      try { await fn(items[i], i); } catch (e) { if (!failed) failed = e; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  if (failed) throw failed;
}

/* a function wrapped so at most `n` calls run at once; the rest wait their turn */
function limited(n, fn) {
  let live = 0; const waiting = [];
  const go = () => { while (live < n && waiting.length) { live++; const w = waiting.shift(); w(); } };
  const wrap = f => (...args) => new Promise((resolve, reject) => {
    waiting.push(() => { Promise.resolve().then(() => f(...args)).then(resolve, reject).then(() => { live--; go(); }); });
    go();
  });
  return fn.backup ? Object.assign(wrap(fn), { backup: wrap(fn.backup) }) : wrap(fn);   // the backup (usage.js) shares the turns
}

/* a chain: each task starts when the one before it has finished (database writes one at a time) */
function serial() {
  let tail = Promise.resolve();
  return task => { const r = tail.then(task); tail = r.then(() => {}, () => {}); return r; };
}

const VISIT = /\b(?:showing|viewing|open house|tour|O\/H|OHBA)\b/i;
const LEAD = /^\s*(?:cancell?ed\s*[-:]\s*)?([A-Z]{2}(?:\s*\/\s*[A-Z]{2})+)(?![A-Za-z])/;   // two or more: Claude reads a single one
function eventOf(c) { return (c && c.event) || c || {}; }
const uniq = xs => xs.filter((x, i) => x && xs.indexOf(x) === i);

function dayIn(iso, tz) { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso)); }
function tzOf(market) { return (MARKETS.get(market) || {}).timeZone || Store.NEW_YORK; }

async function runCalendar(o) {
  const cfg = o.cfg, home = cfg.home, client = o.client, cal = o.cal;
  if (!o.ask || o.second === null) return { aborted: 'No Anthropic key in the helper config' };
  const clock = o.clock || Date.now, budget = o.budgetMs || BUDGET_MS;
  let started = clock();
  const over = () => clock() - started >= budget;
  const nowMs = () => o.now || Date.now();
  /* Every question to Claude is paid and goes through the helper's guard (helper/usage.js): a daily limit shared
     by every job, and no more questions until tomorrow once Claude's side says no (no credit, a bad key). A question
     that fails any other way but slow or unusable (Claude down, the network) is not asked again this run. Either
     way the events stay queued, the log says why once, and the run ends as a normal one. */
  const usage = o.usage || Usage.createUsage(home, { claudeADay: o.asksADay, now: nowMs });
  let stopped = null;   // why no more questions go out this run
  const own = o.asksADay ? Infinity : CALENDAR_A_DAY;
  const spent = () => { const u = usage.status(); return !!u.blocked || (u.jobs.calendar || 0) >= own; };
  /* when only the second reader is down or not allowed, the first goes on: what it calls work waits (`waits`) for the next run */
  const waiting = { down: null, refs: new Set() }, refOf = c => c.calendar + '/' + ((c.event || {}).id || c.eventId);
  const hold = g => g.copies.forEach(c => waiting.refs.add(refOf(c)));   // stays queued, not looked at again this run
  const asker = (guarded, isSecond) => async (prompt, schema) => {
    if (stopped) throw Object.assign(new Error(stopped), { stopAsking: true });
    if (isSecond && waiting.down) throw Object.assign(new Error(waiting.down), { waits: true });
    if (spent()) {
      stopped = 'the calendar\'s ' + own + ' questions for today are used; the rest wait for tomorrow';
      throw Object.assign(new Error(stopped), { stopAsking: true });
    }
    try { return await guarded(prompt, schema); }
    catch (e) {
      if (e && e.stopAsking && !e.alone) { stopped = e.message; throw e; }
      if (!e || e.unusable || /in time/.test(e.message || '')) throw e;
      if (isSecond) {
        waiting.down = e.alone ? e.message : 'the second reading could not be asked (' + String(e.message || e).slice(0, 80).replace(/\s+/g, ' ') + '); what needs it waits for the next run';
        throw Object.assign(new Error(waiting.down), { waits: true });
      }
      stopped = 'Claude could not be asked (' + String(e.message || e).slice(0, 80).replace(/\s+/g, ' ') + '); the events wait for the next run';
      throw Object.assign(new Error(stopped), { stopAsking: true });
    }
  };
  /* both readers count as the calendar's: one limit for the two */
  const ask = asker(usage.guard(limited(ASK_PARALLEL, o.ask), 'calendar'));
  const second = o.second ? asker(usage.guard(limited(ASK_PARALLEL, o.second), 'calendar', { alone: 'the second reading of calendar events' }), true) : null;
  const locked = serial();
  const counts = { read: 0, asked: 0, series: 0, work: 0, personal: 0, unsure: 0, removed: 0, waiting: 0 };
  const log = o.log || (m => console.log(m));

  const memo = o.memo || {};
  const store = memo.store || (memo.store = Store.createStore(client));
  const seen = C.createSeen(cfg);
  const rosterIds = new Set(roster().map(p => p.id));
  const initials = rosterInitials();

  let calIds = null, places = null;
  const dealCache = new Map();
  const done = [];   // references finished this run; leave the queue at the next flush

  const calendarId = async name => {
    if (!calIds) calIds = cal.calendars().then(list => { const m = {}; list.forEach(e => { m[Cal.calendarName(e)] = e.id; }); return m; });
    return (await calIds)[name] || null;
  };
  const getPlaces = async () => {
    if (places) return places;
    if (!memo.places || clock() - memo.placesAt >= PLACES_MS) {
      memo.placesAt = clock();
      memo.places = client.select('places', {}, 'id,address,town,label,market,key');
      memo.places.catch(() => { memo.places = null; });
    }
    return (places = memo.places);
  };
  const dealsOf = async id => {
    if (!dealCache.has(id)) dealCache.set(id, client.select('properties', { place_id: id }, 'id,place_id,side,stage,milestones,core,created_at'));
    return dealCache.get(id);
  };

  /* what has been finished leaves the queue, and what Claude said is saved, together */
  function flush() {
    if (done.length) {
      const gone = new Set(done.map(r => r.calendar + '/' + r.eventId));
      savePending(home, loadPending(home).filter(p => !gone.has(p.calendar + '/' + p.eventId)));
      done.length = 0;
    }
    seen.save();
  }

  /* ---------- removals ---------- */
  async function removeCopy(calendar, eventId) {
    const row = store.rowOfCopy(calendar, eventId);
    seen.dropCopy(calendar, eventId);
    if (!row) return;
    const left = (row.copies || []).filter(c => !(c.calendar === calendar && c.eventId === eventId));
    if (!left.length) { await store.remove(row.event_key); seen.forget(row.event_key); counts.removed++; }
    else await store.setCopies(row.event_key, left);
  }

  /* ---------- one group ----------
     Each group has two halves. The first asks (Claude, and the database reads that go with it) and may run
     beside other groups' first halves. It returns the second half, a function that makes the database writes:
     those run one at a time (locked), and only after one succeeds does the group's reference leave the queue
     and its verdict get cached (seen.record is inside the write half). */
  const agentsOf = (g, v) => {
    const ids = [];
    g.copies.concat(g.siblings || []).forEach(c => { const p = Cal.known(c.calendar) ? Cal.PEOPLE[c.calendar] : null; if (p && p.rosterId) ids.push(p.rosterId); });
    /* "KC - Showing", and "JG/AG - Meet the painter": everyone named at the front of the title is on it */
    const named = [(v && v.agentInitials) || ''];
    g.copies.forEach(c => { const m = LEAD.exec(cleanTitle((eventOf(c) || {}).summary || '')); if (m) named.push(...m[1].split('/').map(x => x.trim())); });
    named.forEach(x => { if (typeof initials[x] === 'string' && rosterIds.has(initials[x])) ids.push(initials[x]); });
    return uniq(ids).filter(id => rosterIds.has(id));
  };

  async function judgedPersonal(g) {
    if (store.byKey(g.key)) { await store.remove(g.key); counts.removed++; }
    seen.record(g, 'no'); Review.drop(home, g.key); counts.personal++;
  }
  async function judgedUnsure(g) {
    if (store.byKey(g.key)) { await store.remove(g.key); counts.removed++; }
    seen.record(g, 'unsure'); Review.addUnsure(home, g); counts.unsure++;
  }
  /* the asking half of work: place, deal and the feedback lines */
  const notesInRun = new Set();
  async function readyWork(g, v, cands) {
    const place = v.place >= 0 ? cands[v.place] : null;
    const agentIds = agentsOf(g, v);
    const calendars = g.copies.concat(g.siblings || []).map(c => c.calendar);
    const market = Cal.eventMarket({ placeMarket: place && place.market, copyCalendars: calendars, agentIds, locations: g.copies.map(c => (eventOf(c) || {}).location) });
    const tz = tzOf(market);
    const first = g.copies.map(eventOf).find(e => e.start) || {};
    const day = first.start && first.start.dateTime ? dayIn(first.start.dateTime, tz) : (first.start && first.start.date) || '';
    const deal = place ? M.dealOn(place, await dealsOf(place.id), day) : null;
    const kind = C.kindFor(v.kind, g.copies.map(c => (eventOf(c) || {}).summary || ''), deal, M.listedOn(deal, day));
    /* only a showing's or an open house's notes can hold what visitors said: a meeting's are never asked about
       (429 of the 1,270 questions a full read took, 2026-12-27) */
    const hasVisitors = /_showing$|^open_house$/.test(kind) || (kind !== v.kind ? false : g.copies.some(c => VISIT.test((eventOf(c) || {}).summary || '')));
    /* a repeating meeting's notes are the same on every date: they are asked about once per series, on the first date
       (only a hash of the notes is kept); a date whose notes were changed is asked about for itself */
    let notes = [], heard = null, kept = false;
    const sKey = seriesOf(g), nHash = sKey ? crypto.createHash('sha1').update(g.copies.map(c => String((eventOf(c) || {}).description || '')).join('\n')).digest('hex').slice(0, 16) : null;
    if (hasVisitors && !(sKey && (seen.notesAsked(sKey, nHash) || notesInRun.has(sKey + nHash)))) {
      if (sKey) notesInRun.add(sKey + nHash);   // dates judged side by side in this run: the first one asks
      try { notes = await C.notesFeedback({ ask, group: g }); if (sKey) heard = [sKey, nHash]; }
      catch (e) { if (!e || !e.unusable) throw e; }   // notes Claude couldn't answer about: the event is stored without feedback lines
    }
    else kept = hasVisitors;   // asked about before, and the notes haven't changed: the lines it has stay
    return { place, agentIds, market, tz, deal, notes, kind, heard, kept };
  }
  async function judgedWork(g, v, w, his) {   // his: Matt himself said work
    /* the stored rows are kept in memory for a day, and a person may have linked this showing to its listing since
       (link_showing, 0032): the one row is read again so their link is kept, not written over */
    let existing = store.byKey(g.key);
    if (existing) {
      try { const now1 = await client.select('calendar_events', { event_key: g.key }); if (now1 && now1[0]) existing = now1[0]; }
      catch (e) { /* the copy in memory serves */ }
    }
    const row = Store.buildRow({ group: g, verdict: Object.assign({}, v, { kind: w.kind }), place: w.place, deal: w.deal, notes: w.kept && existing ? (existing.notes_feedback || []).filter(n => !C.barred(n.text)) : w.notes, existing, market: w.market, agentIds: w.agentIds, tz: w.tz, show: his });
    const saved = await store.upsert(row);
    if (w.heard) seen.recordNotes(w.heard[0], w.heard[1]);   // only once stored: a run stopped before this asks about them again
    if (his) seen.answer(g.key, 'work', C.shownAs(g));
    seen.record(g, 'yes'); if (saved.hidden_at) Review.addUnsure(home, g); else Review.drop(home, g.key);   // hidden (0071): it stays on his list
    counts.work++;
  }
  const judge = (g, work, v, w, his) => work === 'yes' ? judgedWork(g, v, w, his) : work === 'no' ? judgedPersonal(g) : judgedUnsure(g);

  /* A repeating meeting comes from Google as one event per date. Its dates share one answer: the first is asked
     about, and the others (same series, same title and place written on it) take that answer without a paid
     call. An answer the first reader wasn't sure of is not shared, so each such date still reaches Claude and Matt's list;
     one the two readers disagreed on is, so each date reaches Matt's list without being asked about again.
     The key holds no title, only a hash of it. Dates asked about in the same run wait for the one call. */
  const seriesOf = g => {
    const e = g.copies.map(eventOf).find(x => x && x.recurringEventId);
    return e ? e.recurringEventId + '|' + crypto.createHash('sha1').update(String(e.summary || '') + '\n' + String(e.location || '')).digest('hex').slice(0, 16) : null;
  };
  const seriesAsks = new Map();
  const fromSeries = (s, cands) => {
    if (!s) return null;
    const place = s.placeId ? cands.findIndex(c => c.id === s.placeId) : -1;
    if (s.placeId && place === -1) return null;   // the place it named isn't offered for this date: ask
    return { work: s.work, kind: s.kind, cancelled: s.cancelled, place, sameEvent: true, agentInitials: s.agentInitials || '' };
  };
  /* Only an event both readers call work is work. The second reader gets the same question and nothing of the first's
     answer; when it says anything else the event is unsure, so it goes to Matt's list and never to the page. When it can't
     answer (slow, down, or the day's questions are used) the error goes up, nothing is stored and the event stays queued;
     the first answer is kept by a hash of the question, so the next run asks only the second. Three slow answers in three
     runs, or one that can't be used, end it: unsure. A group Matt has already called work needs no second reading. */
  async function readTwice(g, cands, fixed) {
    const id = second ? crypto.createHash('sha1').update(C.promptFor(g, cands)).digest('hex').slice(0, 24) : null;
    const held = second && seen.half(id);
    let v;
    if (held) v = held.v;
    else { counts.asked++; v = await C.verdict({ ask, group: g, candidates: cands }); }
    if (!second || v.work !== 'yes' || fixed === 'yes' || (g.sameStart && !v.sameEvent)) return v;
    if (!held) seen.recordHalf(id, v);
    let v2;
    try { counts.asked++; v2 = await C.verdict({ ask: second, group: g, candidates: cands }); }
    catch (e) {
      const slow = e && !e.stopAsking && /in time/.test(e.message || '');
      if (!(e && e.unusable) && !(slow && seen.halfFailed(id) >= SECOND_TRIES)) throw e;
      v2 = { work: 'unsure' };
    }
    seen.dropHalf(id);
    if (g.sameStart && !v2.sameEvent) return Object.assign({}, v, { sameEvent: false });   // not one event to both: each is read on its own
    return v2.work === 'yes' ? Object.assign({}, v, { twice: true }) : Object.assign({}, v, { work: 'unsure', twice: true });
  }
  /* an answer the other dates of a repeating meeting may take: "work" only once both readers said so */
  const shareable = v => !!v && (v.twice || v.work === 'no' || (v.work === 'yes' && !second));
  async function seriesVerdict(g, cands, fixed) {
    const key = seriesOf(g);
    const askNow = () => readTwice(g, cands, fixed);
    if (!key) return askNow();
    const stored = seen.series(key), known = shareable(stored) ? fromSeries(stored, cands) : null;
    if (known) { counts.series++; return known; }
    if (seriesAsks.has(key)) {
      const first = await seriesAsks.get(key).catch(e => { if (e && (e.waits || e.stopAsking)) throw e; return null; });
      const shared = shareable(first) ? fromSeries({ work: first.work, kind: first.kind, cancelled: first.cancelled, placeId: first.placeId, agentInitials: first.agentInitials }, cands) : null;
      if (shared) { counts.series++; return shared; }
      return askNow();
    }
    const p = askNow().then(v => Object.assign({}, v, { placeId: v.place >= 0 && cands[v.place] ? cands[v.place].id : null }));
    seriesAsks.set(key, p);
    const v = await p;
    if (shareable(v)) seen.recordSeries(key, { work: v.work, twice: !!v.twice, kind: v.kind, cancelled: v.cancelled, placeId: v.placeId, agentInitials: v.agentInitials });
    return v;
  }

  /* the verdict for one group: returns its write half, or null when it is cached */
  async function decide(g) {
    const hit = seen.get(g.key);
    const said = hit && seen.answerFor(g), fixed = said === 'work' ? 'yes' : said === 'personal' ? 'no' : null;
    /* Matt said "work" to an event that isn't on the page (never stored, or hidden by a second look, 0071; read afresh, since the
       rows in memory may be a day old): it goes on */
    const offPage = async () => { const r = store.byKey(g.key) && (await client.select('calendar_events', { event_key: g.key }))[0]; return !r || !!r.hidden_at; };
    if (hit && seen.fresh(g) && !(fixed === 'yes' && await offPage())) return null;   // not asked again
    if (fixed === 'no') return () => judgedPersonal(g);
    const cands = M.candidates(g, await getPlaces(), { agentIds: agentsOf(g, null) });
    let v;
    try { v = await seriesVerdict(g, cands, fixed); }
    catch (e) {
      if (!e || !e.unusable) throw e;
      /* no usable answer, and asking again would give the same: Matt's list gets it (his own earlier answer still stands) */
      if (fixed === 'yes') throw e;
      return () => judgedUnsure(g);
    }
    const work = fixed || v.work;
    const w = work === 'yes' ? await readyWork(g, v, cands) : null;
    return () => judge(g, work, v, w, fixed === 'yes');
  }

  /* groups starting together that might be one event: Claude is asked about the copies together.
     Returns the write halves, in order. */
  async function each(cluster) {
    const writes = [];
    for (const x of cluster) {
      let w;
      try { w = await decide(Object.assign({}, x, { sameStart: false })); }
      catch (e) { if (!e || !e.waits) throw e; hold(x); continue; }   // only this one waits
      if (w) writes.push(w);
    }
    return writes;
  }
  async function decideCluster(cluster) {
    const cached = cluster.every(x => seen.get(x.key) && seen.fresh(x));
    if (cluster.length > 1 && !cached) {
      /* the row that stays is one a person linked or wrote feedback on, if there is one */
      const stored = cluster.filter(x => store.byKey(x.key)), touched = new Set(stored.filter(x => store.byKey(x.key).match_source === 'person').map(x => x.key));
      for (const x of stored) if ((await client.select('showing_feedback', { event_key: x.key }, 'event_key')).length) touched.add(x.key);
      for (const x of stored) if (((await client.select('calendar_events', { event_key: x.key }))[0] || {}).hidden_at) return each(cluster);   // a hidden one (0071) never comes back inside another
      if (touched.size > 1) return each(cluster);   // people worked on both: they stay apart
      const keys = cluster.map(x => x.key).sort((a, b) => (touched.has(b) - touched.has(a)) || (a < b ? -1 : 1));
      const sibs = {};
      cluster.forEach(x => x.siblings.forEach(s => { sibs[s.calendar + '/' + s.eventId] = s; }));
      const merged = { key: keys[0], known: cluster.some(x => x.known), copies: [].concat.apply([], cluster.map(x => x.copies)),
        siblings: Object.keys(sibs).map(k => sibs[k]), title: cluster[0].title, work: null, sameStart: true, sameStartWith: [] };
      const cands = M.candidates(merged, await getPlaces(), { agentIds: agentsOf(merged, null) });
      /* what Matt said about each. "Work" from him stands for the whole set only when he said it of every one: his answer
         about one event never publishes another's title */
      const answers = cluster.map(x => seen.answerFor(x)), said = uniq(answers), whole = answers.every(Boolean) && said.length === 1;
      let v = null;
      try { v = await readTwice(merged, cands, whole && said[0] === 'work' ? 'yes' : null); }
      catch (e) { if (!e || !e.unusable) throw e; }   // no usable answer about the set: each group is asked on its own below
      if (v && v.sameEvent) {
        /* Matt's own answer stands; if he gave two different ones, or the readers don't agree with a "work" he gave to part of it, they stay apart */
        if (said.length > 1) return each(cluster);
        const his = said.length ? (said[0] === 'work' ? 'yes' : 'no') : null;
        if (his === 'yes' && !whole && v.work !== 'yes') return each(cluster);
        const work = his || v.work;
        if (touched.size && work !== 'yes') return each(cluster);   // never takes away a row people worked on
        if (whole || his === 'no') seen.answer(merged.key, said[0], C.shownAs(merged));
        merged.sameStart = false;
        const w = work === 'yes' ? await readyWork(merged, v, cands) : null;
        return [async () => {
          for (const x of cluster) if (x.key !== merged.key) { if (store.byKey(x.key)) { await store.remove(x.key); } seen.forget(x.key); Review.drop(home, x.key); }
          await judge(merged, work, v, w);
        }];
      }
    }
    const writes = [];
    /* a meeting that happens to start with two copies of one showing ("GK: Showing" and "Showing at 69 W 9th St") kept
       them apart, and the showing counted twice: when the whole set isn't one event, the ones naming the same home,
       or with the same title, are asked about on their own */
    if (cluster.length > 2 && !cached) {
      const homes = new Map(), titles = new Map(), noHome = [];
      for (const x of cluster) {
        const near = M.candidates(x, await getPlaces(), { agentIds: agentsOf(x, null) })[0];
        if (near) homes.set(near.id, (homes.get(near.id) || []).concat(x));
        else if (x.copies.some(c => VISIT.test((eventOf(c) || {}).summary || '') && !String((eventOf(c) || {}).location || '').trim())) noHome.push(x);
        else {   // the same meeting invited twice ("Synced invitation: Weekly Meeting @ Mon ..." and "Weekly Meeting")
          const t = String((eventOf(x.copies[0]) || {}).summary || ''), k = /cancell?ed/i.test(t) + Store.forTeam(cleanTitle(t)).toLowerCase();
          titles.set(k, (titles.get(k) || []).concat(x));
        }
      }
      if (homes.size === 1) homes.forEach((s, id) => homes.set(id, s.concat(noHome)));   // "GK: Showing" with no place on it
      const sets = Array.from(homes.values()).concat(Array.from(titles.values())).filter(s => s.length > 1 && s.length < cluster.length);
      for (const s of sets) { try { writes.push(...await decideCluster(s)); } catch (e) { if (!e || !e.waits) throw e; s.forEach(hold); } cluster = cluster.filter(x => s.indexOf(x) === -1); }
    }
    return writes.concat(await each(cluster));
  }

  /* ---------- the one-time tidy of stored rows ---------- */
  async function tidyStored() {
    if (loadState(home).tidied === TIDY) return;
    let fb;
    try { fb = new Set((await client.select('showing_feedback', {}, 'event_key')).map(r => r.event_key)); }
    catch (e) { log('calendar: the one-time tidy of stored events waits: the notes could not be read (' + String(e && e.message || e).slice(0, 80) + ')'); return; }
    const before = store.rows().length;
    const plan = planTidy(store.rows(), fb);
    const t = { merged: 0, retitled: 0 };
    let finished = true;
    for (const op of plan.ops) {
      if (over()) { finished = false; break; }
      try { await store.merge(op); }
      catch (e) { finished = false; log('calendar: the one-time tidy of stored events stopped and will go on next run (' + String(e && e.message || e).slice(0, 80) + ')'); break; }
      op.absorbed.forEach(k => { seen.rekey(k, op.key, op.refs); Review.drop(home, k); });
      if (!op.absorbed.length) seen.rekey(op.key, op.key, op.refs);
      t.merged += op.absorbed.length;
      if (op.patch.title !== undefined) t.retitled++;
    }
    seen.save();
    if (finished) { const s = loadState(home); s.tidied = TIDY; saveState(home, s); }
    if (t.merged || t.retitled || plan.conflicts || !finished)
      log('calendar: tidied stored events: ' + t.merged + ' duplicate rows merged into others, ' + t.retitled + ' titles cleaned, ' +
        plan.conflicts + ' sets left apart because two had notes, ' + (before - t.merged) + ' rows now' + (finished ? '' : ' (not finished, goes on next run)'));
  }

  /* ---------- only the window is stored: 3 months back to 60 days ahead (read.js BACK, AHEAD) ----------
     Run each time the stored rows are about to be read (helper start, once a day, after a failed run).
     A row that starts later than the window: its copies go back in the queue (held: read.js heldBack), its
     cached answer is forgotten so it is asked about again when its time comes, and the row is deleted.
     A row that started before the window is deleted and its cached answers go with it.
     The queue and the cache are saved before each delete, so a crash in between only does this again. */
  async function tidyWindow() {
    const now = nowMs();
    const later = ['starts_at=gt.' + new Date(now + AHEAD).toISOString()], earlier = ['starts_at=lt.' + new Date(now - BACK).toISOString()];
    let far, old;
    try {
      far = await client.select('calendar_events', {}, 'event_key,copies,starts_at', { where: later });
      old = await client.select('calendar_events', {}, 'event_key,copies', { where: earlier });
    } catch (e) { log('calendar: clearing stored events outside the window waits: they could not be read (' + String(e && e.message || e).slice(0, 80) + ')'); return; }
    if (!far.length && !old.length) return;
    memo.stale = true;   // rows are about to be deleted behind the store's back
    if (far.length) {
      const q = loadPending(home), have = new Set(q.map(p => p.calendar + '/' + p.eventId));
      far.forEach(r => {
        (r.copies || []).forEach(c => {
          const k = c.calendar + '/' + c.eventId;
          if (!have.has(k)) { have.add(k); q.push({ calendar: c.calendar, eventId: c.eventId, updated: null, start: r.starts_at }); }
        });
        seen.forget(r.event_key);
      });
      savePending(home, q);
    }
    old.forEach(r => { (r.copies || []).forEach(c => seen.dropCopy(c.calendar, c.eventId)); seen.forget(r.event_key); Review.drop(home, r.event_key); });
    seen.save();
    try {
      if (far.length) await client.remove('calendar_events', {}, { where: later });
      if (old.length) await client.remove('calendar_events', {}, { where: earlier });
    } catch (e) { log('calendar: clearing stored events outside the window stopped and will go on next time (' + String(e && e.message || e).slice(0, 80) + ')'); return; }
    log('calendar: stored events outside the window were taken out: ' + far.length + ' more than 60 days ahead (each comes back when it is within 60 days), ' + old.length + ' that started more than 3 months ago');
  }

  /* no questions left today, or the second reader can't be asked: a stored event that was moved or called off shows so within the hour, without asking. A new time
     counts once every copy has it (one still at the old time may only be waiting for the office sync), and nothing here takes
     "cancelled" off: only Claude does. What changed also waits in the queue for its question. */
  async function plainFacts() {
    if (!spent() && !waiting.refs.size) return;
    const rows = new Map();
    loadPending(home).forEach(p => {
      const row = !p.removed && p.updated && store.rowOfCopy(p.calendar, p.eventId);
      if (row && Date.parse(p.updated) > Date.parse(row.changed_at || 0)) rows.set(row.event_key, row);
    });
    await pool(Array.from(rows.values()), FETCH_PARALLEL, async row => {
      if (over()) return;
      let copies;
      try { copies = await Promise.all((row.copies || []).map(async c => { const id = await calendarId(c.calendar); return id ? cal.event(id, c.eventId) : null; })); }
      catch (e) { return; }   // Google couldn't say: it stays as it is, and the next run looks again
      copies = copies.filter(e => e && e.status !== 'cancelled' && e.start);
      if (!copies.length) return;
      const times = copies.map(e => Store.timesOf(e, tzOf(row.market))), called = copies.some(e => C.CANCELLED.test(e.summary || ''));
      const agree = times.every(t => t.starts_at === times[0].starts_at && t.all_day === times[0].all_day);
      const patch = Object.assign({}, agree ? Object.assign({}, times[0], { changed_at: new Date(Math.max(...copies.map(e => Date.parse(e.updated) || 0))).toISOString() }) : {}, called ? { cancelled: true } : {});
      if (Object.keys(patch).length) await locked(() => store.patch(row.event_key, patch));
    });
  }

  /* ---------- the run ---------- */
  try {
    if (memo.stale || memo.loadedAt == null || clock() - memo.loadedAt >= STORE_MS) await tidyWindow();
    if (memo.stale || memo.loadedAt == null || clock() - memo.loadedAt >= STORE_MS) { await store.load(); memo.loadedAt = clock(); memo.stale = false; }
    const ready = clock() - started;
    if (ready >= budget) log('calendar: reading the stored events took ' + Math.round(ready / 1000) + ' seconds, longer than a whole run is meant to; the run carries on');
    started = clock();   // the limit is on new work, and it starts here
    await tidyStored();

    const dropped = dropUnstarted(home);
    if (dropped) log('calendar: the waiting list held ' + dropped + ' events saved without their start times, so it was cleared and the next read is a full one');

    /* an event moved in Google to a date outside the window is not worked (held, or dropped as old), so the row stored
       under its old date would stay on the Calendar page: that row goes now, and the event is judged again if and when
       its new date comes inside the window */
    {
      const t0 = nowMs();
      for (const p of loadPending(home)) {
        if (p.removed || !p.start) continue;
        if ((heldBack(p, t0) || Date.parse(p.start) < t0 - BACK) && store.rowOfCopy(p.calendar, p.eventId)) await removeCopy(p.calendar, p.eventId);
      }
    }
    const old = dropOld(home, nowMs());
    if (old) log('calendar: ' + old + ' waiting events started more than 3 months ago, so they were taken off the list unjudged');

    /* unsure answers given under an older prompt go back on the queue (their copies come from Matt's review list,
       which holds each one's start), so they are asked again under the new one */
    {
      const q = loadPending(home), have = new Set(q.map(p => p.calendar + '/' + p.eventId));
      let added = 0;
      Review.load(home).items.forEach(it => {
        if (!seen.staleUnsure(it.key)) return;
        (it.copies || []).forEach(c => {
          const k = c.calendar + '/' + c.eventId;
          if (!have.has(k)) { have.add(k); q.push({ calendar: c.calendar, eventId: c.eventId, updated: null, start: it.start || null }); added++; }
        });
      });
      if (added) savePending(home, q);
    }

    let pending = loadPending(home), didRead = false;
    const readGoogle = async () => {
      didRead = true;
      const now = nowMs();
      const r = await readChanges({ cal, state: loadState(home), now });
      counts.read = r.changed.length + r.removed.length;
      /* a full read lists no removals: a stored copy on that calendar it didn't return is gone */
      Object.keys(r.full).forEach(name => {
        const got = new Set(r.full[name]);
        store.rows().forEach(row => {
          if (Date.parse(row.ends_at || row.starts_at) < now - BACK) return;   // a full read doesn't go back that far
          (row.copies || []).forEach(c => { if (c.calendar === name && !got.has(c.eventId) && !r.removed.some(x => x.calendar === name && x.eventId === c.eventId)) r.removed.push({ calendar: name, eventId: c.eventId }); });
        });
      });
      /* Matt may have answered Read or Skip while Google was being read */
      const cur = loadState(home);
      r.state.read = uniq(r.state.read.concat(cur.read));
      r.state.skip = uniq(r.state.skip.concat(cur.skip));
      saveRead(home, r);
      Review.addCalendars(home, r.unknown);
      pending = loadPending(home);
    };
    /* Google is read again once nothing workable is left (refs held for later don't count) */
    /* ... or while the day's questions are used up: a cancelled or moved showing still comes off that hour */
    if ((!workable(pending, nowMs()).length || spent()) && !over()) await readGoogle();

    for (let guard = 0; guard < 1000 && !over(); guard++) {
      pending = orderPending(loadPending(home), nowMs()).filter(p => p.removed || !waiting.refs.has(refOf(p)));
      if (!pending.length) {
        if ((dropped || waiting.refs.size) && !didRead && !over()) { await readGoogle(); continue; }   // only removals were left: now the full read
        break;
      }

      for (const p of pending.filter(x => x.removed)) { if (over()) break; await removeCopy(p.calendar, p.eventId); done.push(p); }
      const rest = pending.filter(x => !x.removed && !done.some(d => d.calendar === x.calendar && d.eventId === x.eventId));
      let n = Math.min(CHUNK, rest.length);
      /* copies of one showing share a start: keep them in one chunk */
      while (n < rest.length && n < CHUNK_MAX && rest[n].start && rest[n].start === rest[n - 1].start) n++;
      const chg = rest.slice(0, n);
      if (!chg.length) { flush(); continue; }

      /* the chunk's events from Google, FETCH_PARALLEL at a time; what each says is handled afterwards, in order */
      const got = new Array(chg.length);
      try {
        await pool(chg, FETCH_PARALLEL, async (p, i) => {
          if (over()) return;
          const id = await calendarId(p.calendar);
          got[i] = id ? { id, e: await cal.event(id, p.eventId) } : { id: null };
        });
      } catch (e) { flush(); throw e; }
      const fetched = [];
      for (let i = 0; i < chg.length; i++) {
        const p = chg[i], x = got[i];
        if (!x) continue;   // over budget before it was fetched: stays queued
        if (!x.id) { done.push(p); continue; }   // the calendar is no longer listed: nothing to fetch, nothing to delete
        if (!x.e || x.e.status === 'cancelled') { await removeCopy(p.calendar, p.eventId); done.push(p); continue; }
        if (saysNothing(x.e)) { await removeCopy(p.calendar, p.eventId); Review.drop(home, instanceKey(p.calendar, x.e)); done.push(p); continue; }   // queued before this rule, or retitled since
        fetched.push({ calendar: p.calendar, event: x.e });
      }

      const groups = groupCopies(fetched, { rows: store.rows(), index: seen.copyIndex() });
      const handled = new Set(), units = [];
      for (const g of groups) {
        if (handled.has(g.key)) continue;
        if (g.sameStart) {
          const cluster = [g].concat(groups.filter(x => x !== g && !handled.has(x.key) && g.sameStartWith.indexOf(x.key) !== -1));
          cluster.forEach(x => handled.add(x.key));
          units.push(cluster);
        } else { handled.add(g.key); units.push([g]); }
      }
      let slow = false;
      try {
        await pool(units, ASK_PARALLEL, async cluster => {
          if (over() || slow) return;
          let writes;
          try {
            writes = cluster.length === 1 && !cluster[0].sameStart ? [await decide(cluster[0])].filter(Boolean) : await decideCluster(cluster);
          } catch (e) {
            if (e && e.waits) { cluster.forEach(hold); return; }   // the rest go on
            if (/in time/.test(e.message || '') || (e && e.stopAsking)) { slow = true; return; }   // Claude was slow, down, or today's limit is used: the group stays queued
            throw e;
          }
          await locked(async () => { for (const w of writes) await w(); });
          cluster.forEach(x => x.copies.forEach(c => { if (!waiting.refs.has(refOf(c))) done.push({ calendar: c.calendar, eventId: c.event.id }); }));
        });
      } catch (e) { flush(); throw e; }
      flush();
      if (slow) break;
    }

    await plainFacts();
  } catch (e) {
    await plainFacts().catch(() => {});   // one event Google fails on doesn't keep the others at an old time
    memo.stale = true;   // after a failed run the stored rows are read again
    throw e;
  } finally {
    try { flush(); } catch (e) { /* the run's own error is the one to report */ }
  }

  if (stopped || waiting.down) log('calendar: ' + (stopped || waiting.down));
  const left = loadPending(home), now = nowMs();
  counts.waiting = workable(left, now).length;
  const later = left.length - counts.waiting;
  log('calendar: read ' + counts.read + ', asked ' + counts.asked + (counts.series ? ', answered from a repeating meeting ' + counts.series : '') + ', work ' + counts.work + ', personal ' + counts.personal +
    ', unsure ' + counts.unsure + ', removed ' + counts.removed + ', waiting ' + counts.waiting +
    (later ? ', held for later (more than 60 days ahead) ' + later : ''));
  return counts;
}

module.exports = { runCalendar, BUDGET_MS };
