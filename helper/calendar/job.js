/* ============================================================
   THE CALENDAR JOB (stage 10, Task 5): read → group → Claude's verdict (cached) → store.

     const counts = await runCalendar({ cfg, client, cal, ask, now?, clock?, budgetMs?, log? })
        cfg     the helper's config (home, anthropicKey…); client: supabase.js's; cal: google.js's createCalendar
        ask     classify.js makeAsk(cfg), or null without the Anthropic key: then the job returns
                { aborted: 'No Anthropic key in the helper config' } and the runner records a failed run
        → { read, asked, work, personal, unsure, removed, waiting }   counts only; one line with these
                goes to the log. Titles never do.

   It runs inside the runner's tick, one job after another with the Asana jobs, so it is short: each run
   stops STARTING new work after 10 seconds (the Google read, each event fetched and each Claude call are
   counted). What isn't done stays in <home>\\calendar-pending.json (references only), and the next run
   (each minute while the queue holds work, else every 5 minutes) carries on. Google is read again only
   when the queue is empty. The queue is worked nearest-first (read.js orderPending), a chunk at a time:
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

   Reads Google only through the client it is handed (read-only); this file names no Google address.
   ============================================================ */
'use strict';

const { readChanges, saveRead, loadState, saveState, loadPending, savePending, orderPending, dropUnstarted, YEAR } = require('./read.js');
const { group: groupCopies, planTidy } = require('./copies.js');
const C = require('./classify.js');
const M = require('./match.js');
const Cal = require('./calendars.js');
const Store = require('./store.js');
const Review = require('./review.js');
const { roster, rosterInitials } = require('../roster.js');
const MARKETS = require('../../assets/js/markets.js');

const BUDGET_MS = 10000;
const TIDY = 'join-copies-2';   // the marker in calendar-sync.json that the one-time tidy of stored rows has finished (2: the end time no longer keeps copies apart)
const CHUNK = 48;           // refs taken from the queue each round (extended to keep one start's copies together, up to CHUNK_MAX)
const CHUNK_MAX = 72;
const FETCH_PARALLEL = 6;   // events fetched from Google at once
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
  return (...args) => new Promise((resolve, reject) => {
    waiting.push(() => { Promise.resolve().then(() => fn(...args)).then(resolve, reject).then(() => { live--; go(); }); });
    go();
  });
}

/* a chain: each task starts when the one before it has finished (database writes one at a time) */
function serial() {
  let tail = Promise.resolve();
  return task => { const r = tail.then(task); tail = r.then(() => {}, () => {}); return r; };
}

function eventOf(c) { return (c && c.event) || c || {}; }
const uniq = xs => xs.filter((x, i) => x && xs.indexOf(x) === i);

function dayIn(iso, tz) { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso)); }
function tzOf(market) { return (MARKETS.get(market) || {}).timeZone || Store.NEW_YORK; }

async function runCalendar(o) {
  const cfg = o.cfg, home = cfg.home, client = o.client, cal = o.cal;
  if (!o.ask) return { aborted: 'No Anthropic key in the helper config' };
  const clock = o.clock || Date.now, started = clock(), budget = o.budgetMs || BUDGET_MS;
  const over = () => clock() - started >= budget;
  const nowMs = () => o.now || Date.now();
  const ask = limited(ASK_PARALLEL, o.ask);
  const locked = serial();
  const counts = { read: 0, asked: 0, work: 0, personal: 0, unsure: 0, removed: 0, waiting: 0 };
  const log = o.log || (m => console.log(m));

  const store = Store.createStore(client);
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
  const getPlaces = async () => places || (places = client.select('places', {}, 'id,address,town,label,market,key'));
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
    const byTitle = initials[(v && v.agentInitials) || ''];
    if (typeof byTitle === 'string' && rosterIds.has(byTitle)) ids.push(byTitle);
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
  async function readyWork(g, v, cands) {
    const place = v.place >= 0 ? cands[v.place] : null;
    const agentIds = agentsOf(g, v);
    const calendars = g.copies.concat(g.siblings || []).map(c => c.calendar);
    const market = Cal.eventMarket({ placeMarket: place && place.market, copyCalendars: calendars, agentIds });
    const tz = tzOf(market);
    const first = g.copies.map(eventOf).find(e => e.start) || {};
    const day = first.start && first.start.dateTime ? dayIn(first.start.dateTime, tz) : (first.start && first.start.date) || '';
    const deal = place ? M.dealOn(place, await dealsOf(place.id), day) : null;
    const notes = await C.notesFeedback({ ask, group: g });
    return { place, agentIds, market, tz, deal, notes };
  }
  async function judgedWork(g, v, w) {
    const row = Store.buildRow({ group: g, verdict: v, place: w.place, deal: w.deal, notes: w.notes, existing: store.byKey(g.key), market: w.market, agentIds: w.agentIds, tz: w.tz });
    await store.upsert(row);
    seen.record(g, 'yes'); Review.drop(home, g.key); counts.work++;
  }
  const judge = (g, work, v, w) => work === 'yes' ? judgedWork(g, v, w) : work === 'no' ? judgedPersonal(g) : judgedUnsure(g);

  /* the verdict for one group: returns its write half, or null when it is cached */
  async function decide(g) {
    const hit = seen.get(g.key);
    const fixed = hit && hit.answered === 'work' ? 'yes' : hit && hit.answered === 'personal' ? 'no' : null;
    if (hit && seen.fresh(g) && !(fixed === 'yes' && !store.byKey(g.key))) return null;   // not asked again
    if (fixed === 'no') return () => judgedPersonal(g);
    const cands = M.candidates(g, await getPlaces(), { agentIds: agentsOf(g, null) });
    counts.asked++;
    const v = await C.verdict({ ask, group: g, candidates: cands });
    const work = fixed || v.work;
    const w = work === 'yes' ? await readyWork(g, v, cands) : null;
    return () => judge(g, work, v, w);
  }

  /* groups starting together that might be one event: Claude is asked about the copies together.
     â†’ the write halves, in order */
  async function decideCluster(cluster) {
    const cached = cluster.every(x => seen.get(x.key) && seen.fresh(x));
    if (cluster.length > 1 && !cached) {
      const keys = cluster.map(x => x.key).sort();
      const sibs = {};
      cluster.forEach(x => x.siblings.forEach(s => { sibs[s.calendar + '/' + s.eventId] = s; }));
      const merged = { key: keys[0], known: cluster.some(x => x.known), copies: [].concat.apply([], cluster.map(x => x.copies)),
        siblings: Object.keys(sibs).map(k => sibs[k]), title: cluster[0].title, work: null, sameStart: true, sameStartWith: [] };
      const cands = M.candidates(merged, await getPlaces(), { agentIds: agentsOf(merged, null) });
      counts.asked++;
      const v = await C.verdict({ ask, group: merged, candidates: cands });
      if (v.sameEvent) {
        const work = v.work;
        merged.sameStart = false;
        const w = work === 'yes' ? await readyWork(merged, v, cands) : null;
        return [async () => {
          for (const x of cluster) if (x.key !== merged.key) { if (store.byKey(x.key)) { await store.remove(x.key); } seen.forget(x.key); Review.drop(home, x.key); }
          await judge(merged, work, v, w);
        }];
      }
    }
    const writes = [];
    for (const x of cluster) { const w = await decide(Object.assign({}, x, { sameStart: false })); if (w) writes.push(w); }
    return writes;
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

  /* ---------- the run ---------- */
  try {
    await store.load();
    await tidyStored();

    const dropped = dropUnstarted(home);
    if (dropped) log('calendar: the waiting list held ' + dropped + ' events saved without their start times, so it was cleared and the next read is a full one');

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
          if (Date.parse(row.ends_at || row.starts_at) < now - YEAR) return;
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
    if (!pending.length && !over()) await readGoogle();

    for (let guard = 0; guard < 1000 && !over(); guard++) {
      pending = orderPending(loadPending(home), nowMs());
      if (!pending.length) {
        if (dropped && !didRead && !over()) { await readGoogle(); continue; }   // only removals were left: now the full read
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
            if (/in time/.test(e.message || '')) { slow = true; return; }   // Claude was slow: the group stays queued
            throw e;
          }
          await locked(async () => { for (const w of writes) await w(); });
          cluster.forEach(x => x.copies.forEach(c => done.push({ calendar: c.calendar, eventId: c.event.id })));
        });
      } catch (e) { flush(); throw e; }
      flush();
      if (slow) break;
    }
  } finally {
    try { flush(); } catch (e) { /* the run's own error is the one to report */ }
  }

  counts.waiting = loadPending(home).length;
  log('calendar: read ' + counts.read + ', asked ' + counts.asked + ', work ' + counts.work + ', personal ' + counts.personal +
    ', unsure ' + counts.unsure + ', removed ' + counts.removed + ', waiting ' + counts.waiting);
  return counts;
}

module.exports = { runCalendar, BUDGET_MS };
