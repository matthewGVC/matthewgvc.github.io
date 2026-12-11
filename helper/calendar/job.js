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
   when the queue is empty.

   A group is the unit of work: its copies' references leave the queue once the group is stored or judged,
   and its verdict is remembered (calendar-seen.json) only after the database write succeeded, so a
   crash re-does at most the group in hand. Only work ('yes') is written; personal and unsure never
   are, and only remove a row that already exists (a work event retitled personal leaves the page).
   Copies deleted in Google are removed; a row goes when every copy is gone. After a full read, stored
   copies on that calendar the read didn't return count as deleted too.

   Reads Google only through the client it is handed (read-only); this file names no Google address.
   ============================================================ */
'use strict';

const { readChanges, saveRead, loadState, loadPending, savePending, YEAR } = require('./read.js');
const { group: groupCopies } = require('./copies.js');
const C = require('./classify.js');
const M = require('./match.js');
const Cal = require('./calendars.js');
const Store = require('./store.js');
const Review = require('./review.js');
const { roster, rosterInitials } = require('../roster.js');
const MARKETS = require('../../assets/js/markets.js');

const BUDGET_MS = 10000;
const CHUNK = 25;

function eventOf(c) { return (c && c.event) || c || {}; }
const uniq = xs => xs.filter((x, i) => x && xs.indexOf(x) === i);

function dayIn(iso, tz) { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso)); }
function tzOf(market) { return (MARKETS.get(market) || {}).timeZone || Store.NEW_YORK; }

async function runCalendar(o) {
  const cfg = o.cfg, home = cfg.home, client = o.client, cal = o.cal;
  if (!o.ask) return { aborted: 'No Anthropic key in the helper config' };
  const clock = o.clock || Date.now, started = clock(), budget = o.budgetMs || BUDGET_MS;
  const over = () => clock() - started >= budget;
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
    if (!calIds) { calIds = {}; (await cal.calendars()).forEach(e => { calIds[Cal.calendarName(e)] = e.id; }); }
    return calIds[name] || null;
  };
  const getPlaces = async () => places || (places = await client.select('places', {}, 'id,address,town,label,market,key'));
  const dealsOf = async id => {
    if (!dealCache.has(id)) dealCache.set(id, await client.select('properties', { place_id: id }, 'id,place_id,side,stage,milestones,core,created_at'));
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

  /* ---------- one group ---------- */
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
  async function judgedWork(g, v, cands) {
    const place = v.place >= 0 ? cands[v.place] : null;
    const agentIds = agentsOf(g, v);
    const calendars = g.copies.concat(g.siblings || []).map(c => c.calendar);
    const market = Cal.eventMarket({ placeMarket: place && place.market, copyCalendars: calendars, agentIds });
    const tz = tzOf(market);
    const first = g.copies.map(eventOf).find(e => e.start) || {};
    const day = first.start && first.start.dateTime ? dayIn(first.start.dateTime, tz) : (first.start && first.start.date) || '';
    const deal = place ? M.dealOn(place, await dealsOf(place.id), day) : null;
    const notes = await C.notesFeedback({ ask: o.ask, group: g });
    const row = Store.buildRow({ group: g, verdict: v, place, deal, notes, existing: store.byKey(g.key), market, agentIds, tz });
    await store.upsert(row);
    seen.record(g, 'yes'); Review.drop(home, g.key); counts.work++;
  }

  /* the verdict for one group, or nothing when it is cached */
  async function decide(g) {
    const hit = seen.get(g.key);
    const fixed = hit && hit.answered === 'work' ? 'yes' : hit && hit.answered === 'personal' ? 'no' : null;
    if (hit && seen.fresh(g) && !(fixed === 'yes' && !store.byKey(g.key))) return;   // not asked again
    if (fixed === 'no') { await judgedPersonal(g); return; }
    const cands = M.candidates(g, await getPlaces(), { agentIds: agentsOf(g, null) });
    counts.asked++;
    const v = await C.verdict({ ask: o.ask, group: g, candidates: cands });
    const work = fixed || v.work;
    if (work === 'yes') await judgedWork(g, v, cands);
    else if (work === 'no') await judgedPersonal(g);
    else await judgedUnsure(g);
  }

  /* groups starting together that might be one event: Claude is asked about the copies together */
  async function decideCluster(g, groups, handled) {
    const cluster = [g].concat(groups.filter(x => x !== g && !handled.has(x.key) && g.sameStartWith.indexOf(x.key) !== -1));
    cluster.forEach(x => handled.add(x.key));
    const cached = cluster.every(x => seen.get(x.key) && seen.fresh(x));
    if (cluster.length > 1 && !cached) {
      const keys = cluster.map(x => x.key).sort();
      const sibs = {};
      cluster.forEach(x => x.siblings.forEach(s => { sibs[s.calendar + '/' + s.eventId] = s; }));
      const merged = { key: keys[0], known: cluster.some(x => x.known), copies: [].concat.apply([], cluster.map(x => x.copies)),
        siblings: Object.keys(sibs).map(k => sibs[k]), title: g.title, work: null, sameStart: true, sameStartWith: [] };
      const cands = M.candidates(merged, await getPlaces(), { agentIds: agentsOf(merged, null) });
      counts.asked++;
      const v = await C.verdict({ ask: o.ask, group: merged, candidates: cands });
      if (v.sameEvent) {
        const work = v.work;
        for (const x of cluster) if (x.key !== merged.key) { if (store.byKey(x.key)) { await store.remove(x.key); } seen.forget(x.key); Review.drop(home, x.key); }
        merged.sameStart = false;
        if (work === 'yes') await judgedWork(merged, v, cands);
        else if (work === 'no') await judgedPersonal(merged);
        else await judgedUnsure(merged);
        return cluster;
      }
    }
    for (const x of cluster) await decide(Object.assign({}, x, { sameStart: false }));
    return cluster;
  }

  /* ---------- the run ---------- */
  try {
    await store.load();

    let pending = loadPending(home);
    if (!pending.length && !over()) {
      const now = o.now || Date.now();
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
    }

    for (let guard = 0; guard < 1000 && !over(); guard++) {
      pending = loadPending(home);
      if (!pending.length) break;

      for (const p of pending.filter(x => x.removed)) { if (over()) break; await removeCopy(p.calendar, p.eventId); done.push(p); }
      const chg = pending.filter(x => !x.removed && !done.some(d => d.calendar === x.calendar && d.eventId === x.eventId)).slice(0, CHUNK);
      if (!chg.length) { flush(); continue; }

      const fetched = [];
      for (const p of chg) {
        if (over()) break;
        const id = await calendarId(p.calendar);
        if (!id) { done.push(p); continue; }   // the calendar is no longer listed: nothing to fetch, nothing to delete
        const e = await cal.event(id, p.eventId);
        if (!e || e.status === 'cancelled') { await removeCopy(p.calendar, p.eventId); done.push(p); continue; }
        fetched.push({ calendar: p.calendar, event: e });
      }

      const groups = groupCopies(fetched, { rows: store.rows(), index: seen.copyIndex() });
      const handled = new Set();
      try {
        for (const g of groups) {
          if (handled.has(g.key)) continue;
          if (over()) break;
          const cluster = g.sameStart ? await decideCluster(g, groups, handled) : (handled.add(g.key), await decide(g), [g]);
          cluster.forEach(x => x.copies.forEach(c => done.push({ calendar: c.calendar, eventId: c.event.id })));
        }
      } catch (e) {
        if (/in time/.test(e.message || '')) { flush(); break; }   // Claude was slow: the group stays queued
        throw e;
      }
      flush();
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
