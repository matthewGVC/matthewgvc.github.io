/* ============================================================
   A SECOND LOOK at the events already on the Calendar page (2026-12-29).

     node scripts/calendar-second-look.js --ask [--max 100]   asks, upcoming first; carries on where it stopped
     node scripts/calendar-second-look.js                     the counts so far
     node scripts/calendar-second-look.js --titles            the ones not called work, for this PC's screen only
     node scripts/calendar-second-look.js --hide              hides those (migration 0071 on, the desktop app stopped)

   They were stored on one model's word; job.js now wants two (readTwice). The first said work already, so only the second
   (classify.js SECOND_MODEL) is asked, about the event as the page shows it, once per title and place. It asks through this PC's
   Claude Code sign-in, never the paid key; an event the hourly job has read since two models are asked needs no question here: --max a day at most, inside the subscription's 150, in one count with the
   desktop app's own (helper/usage.js). A question that fails is not asked again in the same run.

   An answer other than work counts for every event with that title and place, one the hourly job has read twice included: when
   readings disagree the event is hidden and Matt decides.
   --hide deletes nothing: the row gets hidden_at and goes on Matt's own review list, where "work" shows it again. A row a
   person linked, one with feedback, or one Matt has called work is left alone and counted. The answers (exports\calendar-second-look.json) hold no titles.
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const C = require('../helper/calendar/classify.js'), M = require('../helper/calendar/match.js'), Review = require('../helper/calendar/review.js'), Store = require('../helper/calendar/store.js');

const JOB = 'calendar second look', DAY_LIMIT = 150, SPARE = 10, TWICE_SINCE = '2026-12-29T16:01';   // since then the hourly job stores an event only when both models call it work
const twiceIn = seen => r => { const e = seen.get(r.event_key); return !!e && e.work === 'yes' && (e.at || '') >= TWICE_SINCE; };
const idOf = r => crypto.createHash('sha1').update(JSON.stringify([r.title, r.location || ''])).digest('hex').slice(0, 24);
/* the time as Google writes it, in New York's own hours: the model is asked about 6 PM, not 23:00 */
function localTime(iso) {
  const d = new Date(iso), p = {}; new Intl.DateTimeFormat('en-US', { timeZone: Store.NEW_YORK, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(d).forEach(x => { p[x.type] = x.value; });
  const wall = p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute + ':' + p.second, off = Math.round((Date.parse(wall + 'Z') - Math.floor(d / 1000) * 1000) / 3600000);
  return wall + (off < 0 ? '-' : '+') + String(Math.abs(off)).padStart(2, '0') + ':00';
}
const groupOf = r => ({ key: r.event_key, title: r.title, siblings: [], copies: r.copies.map(c => ({ calendar: c.calendar, event: { id: c.eventId, summary: r.title, location: r.location || '',
  start: r.all_day ? { date: r.starts_at.slice(0, 10) } : { dateTime: localTime(r.starts_at) }, end: r.ends_at ? (r.all_day ? { date: r.ends_at.slice(0, 10) } : { dateTime: localTime(r.ends_at) }) : null } })) });
/* what is still to come, the soonest first; then the past, the latest first */
function inOrder(rows, now) {
  const t = r => Date.parse(r.starts_at), ahead = r => t(r) >= now;
  return rows.slice().sort((a, b) => (ahead(b) - ahead(a)) || (ahead(a) ? t(a) - t(b) : t(b) - t(a)));
}
const load = file => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {});   // a damaged file stops the run: its answers aren't thrown away

/* o: { rows, twice, places, file, ask, usage, max, now } → why it stopped, or null when all are answered */
async function look(o) {
  const said = load(o.file), tried = new Set();
  let failed = 0;
  for (const r of inOrder(o.rows, o.now)) {
    const id = idOf(r);
    if (said[id] || tried.has(id) || o.twice(r)) continue;
    tried.add(id);
    const u = o.usage.status();
    if (u.blocked || (u.jobs[JOB] || 0) >= o.max || u.claude >= DAY_LIMIT - SPARE) return 'today\'s questions are used';
    const g = groupOf(r);
    o.usage.count(JOB);   // counted before it is asked, so a crash never asks for free
    try {
      const v = await C.verdict({ ask: o.ask, group: g, candidates: M.candidates(g, o.places, { agentIds: r.agent_ids || [] }) });
      said[id] = { work: v.work, at: new Date(o.now).toISOString() }; failed = 0;
      fs.writeFileSync(o.file + '.tmp', JSON.stringify(said)); fs.renameSync(o.file + '.tmp', o.file);
    } catch (e) {
      if (e.status >= 400 && e.status < 500) return 'Claude turned the question down';
      if (++failed >= 3) return 'three questions failed in a row';
    }
  }
  return null;
}

/* o: { rows, said, feedback: Set of event_key, his: Matt's answers by event_key, client, home, now } → { hidden, left } */
async function hide(o) {
  const out = { hidden: 0, left: 0 };
  for (const r of o.rows) {
    const a = o.said[idOf(r)];
    if (!a || a.work === 'yes' || r.hidden_at) continue;
    if (r.match_source === 'person' || o.feedback.has(r.event_key) || o.his[r.event_key] === 'work') { out.left++; continue; }
    Review.addUnsure(o.home, groupOf(r), true);
    await o.client.update('calendar_events', { event_key: r.event_key }, { hidden_at: new Date(o.now).toISOString() });
    out.hidden++;
  }
  return out;
}

const tally = (rows, said, twice) => { const n = { events: rows.length, work: 0, personal: 0, unsure: 0, 'read twice by the hourly job': 0, 'not asked yet': 0, hidden: 0 };
  rows.forEach(r => { const a = said[idOf(r)]; n[!a ? (twice(r) ? 'read twice by the hourly job' : 'not asked yet') : a.work === 'yes' ? 'work' : a.work === 'no' ? 'personal' : 'unsure']++; if (r.hidden_at) n.hidden++; }); return n; };

async function main() {
  const args = process.argv.slice(2), has = a => args.includes('--' + a), max = has('max') ? Number(args[args.indexOf('--max') + 1]) : 100;
  if (!Number.isInteger(max) || max < 1) throw new Error('--max takes a whole number');
  const { loadConfig, MAIN_EXPORTS } = require('../helper/config.js'), cfg = loadConfig(), client = require('../helper/supabase.js').createClient(cfg);
  const file = path.join(MAIN_EXPORTS, 'calendar-second-look.json'), now = Date.now(), seen = C.createSeen(cfg), twice = twiceIn(seen), rows = await client.select('calendar_events');
  if (has('ask')) {
    const why = await look({ rows, twice, places: await client.select('places', {}, 'id,address,town,label,market,key'), file, max, now,
      ask: require('../helper/claude-via.js').cliAsk({ model: C.SECOND_MODEL }), usage: require('../helper/usage.js').createUsage(cfg.home) });
    console.log(why ? 'Stopped: ' + why : 'Every event has an answer');
  }
  const said = load(file);
  if (has('hide')) console.log('Hidden and left alone:', await hide({ rows: await client.select('calendar_events'), his: seen.answers(), said, client, home: cfg.home, now, feedback: new Set((await client.select('showing_feedback', {}, 'event_key')).map(f => f.event_key)) }));
  if (has('titles')) inOrder(rows, now).forEach(r => { const a = said[idOf(r)]; if (a && a.work !== 'yes') console.log('  title: [' + a.work + (Date.parse(r.starts_at) >= now ? ', upcoming' : '') + '] ' + r.title + (r.location ? ' | ' + r.location : '')); });
  console.log(tally(has('hide') ? await client.select('calendar_events') : rows, said, twice));
}

module.exports = { twiceIn, localTime, look, hide, inOrder, idOf, groupOf, tally, JOB };
if (require.main === module) main().catch(e => { console.error(e.message); process.exit(1); });
