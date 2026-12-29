/* ============================================================
   THE CALENDAR STORE — the only file that writes calendar_events (stage 10, Task 5).

   Work events go to Supabase through the helper's own account (supabase.js). Personal and
   unsure ones never do. This file never talks to Google and never requires google.js.

     const store = createStore(client)
     await store.load()                       → every stored row (read once per run)
     store.rows()                             → the rows as held (updated as this run writes)
     store.byKey(key)  store.rowOfCopy(calendar, eventId)
     await store.upsert(row)                  → the row written (by event_key); a row a person
                                                linked by hand (match_source 'person') keeps its
                                                place, deal, source, who and market: those keys are
                                                left out of the write. When the event's deal is set
                                                or changes, move_feedback(event_key, deal) is called
                                                so the feedback follows it.
     await store.remove(key)                  → deletes a row (a group judged personal or unsure,
                                                or every copy deleted in Google). Its feedback stays.
     await store.setCopies(key, copies)       → a copy deleted, others left
     await store.merge(op)                    → one step of the one-time tidy (copies.js planTidy): the survivor is
                                                patched first, then the rows it absorbed are deleted. A changed deal moves the
                                                survivor's feedback with it. A row with feedback is only ever a survivor.
     buildRow({ group, verdict, place, deal, notes, existing, market, tz })
                                              → the row to write, or the pieces of it (see below)
     zonedMidnight('YYYY-MM-DD', tz)           local midnight of a day in a time zone, as an ISO string
   ============================================================ */
'use strict';

const { cleanTitle, fewestTags } = require('./copies.js');

const NEW_YORK = 'America/New_York';

function offsetMs(ts, tz) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = {};
  f.formatToParts(new Date(ts)).forEach(x => { p[x.type] = x.value; });
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ts / 1000) * 1000;
}

/* local midnight of a calendar day in a time zone, as an ISO string */
function zonedMidnight(date, tz) {
  const [y, m, d] = String(date).slice(0, 10).split('-').map(Number);
  const base = Date.UTC(y, m - 1, d);
  let t = base - offsetMs(base, tz);
  t = base - offsetMs(t, tz);
  return new Date(t).toISOString();
}

function allDay(e) { return !!(e && e.start && e.start.date && !e.start.dateTime); }
function at(x, tz) {
  if (!x) return null;
  if (x.dateTime) return new Date(x.dateTime).toISOString();
  if (x.date) return zonedMidnight(x.date, tz);
  return null;
}

/* The whole title shows to the whole team, buyers' names and phone numbers included (Matt, 2026-11-05, decision 65). Only two
   things come off: an amount of money (barred by the same decision), and what an invitation email wraps round a title
   ("Canceled event: Weekly Meeting @ Mon Dec 7, 2026 11am (a@b.com)"). */
/* An amount is told from a house number, a unit ("PH 10K", "2M"), a year, a time or a lens ("35 mm") by how it is written, or by a
   money word just before it */
const MONEY_WORD = '\\b(?:offers?|counter|price|priced|ask|asking|rent|bid|budget|sold|listed):?' +
  '(?:\\s(?:on|for)\\s\\d[^,;:]{0,40}?(?=\\s(?:at|for|of)\\s))?(?:\\s(?:of|is|at|for|to|review|accepted|reduced|increased|cut|now|[-\\u2013]))*:?\\s';
const MONEY = new RegExp([
  '\\$\\s?\\d[\\d,.]*\\s?(?:k|mm?|mil(?:lion)?)?\\b(?:\\/\\w+)?',
  '\\b\\d+(?:\\.\\d+)?\\s?million\\b', '\\b\\d+\\.\\d+\\s?(?:mm?|mil)\\b', '\\b(?:\\d{3}[-\\u2013])?(?!401k)\\d{3}k\\b',
  '\\b\\d{1,3}(?:,\\d{3}){2,}\\b', '\\b\\d{3},\\d{3}\\b(?!\\s?(?:sf|sq|ft|feet))',
  '(?<=' + MONEY_WORD + ')(?:(?:\\d+(?:\\.\\d+)?\\s?[-\\u2013]\\s?)?\\d+(?:\\.\\d+)?\\s?[km]\\b|\\d{6,8}\\b|\\d{1,3},\\d{3}\\b|' +
    '(?!(?:19|20)\\d\\d\\b)\\d{4,5}(?=\\)|\\.?\\s*$|\\/mo|\\s(?:per|a) month|\\s[-\\u2013]\\s(?:showing|call|meeting|review|signing|lease)\\b))(?:\\/\\w+|\\s(?:per|a) month)?'
].join('|'), 'gi'), MILLIONS = /\b\d+(?:\.\d+)?\s?MM\b/g;   // "2MM" is money, "35 mm" a lens
function without(text) {
  /* a meeting link holds long numbers of its own: links stay, without one person's own pass to a webinar (tk=) */
  return String(text).split(/(\bhttps?:\/\/\S+)/).map((x, i) => (i % 2 ? x.replace(/([?&])tk=[^&\s]*&?/, '$1').replace(/[?&]$/, '') : x.replace(MILLIONS, '').replace(MONEY, ''))).join('');
}
function forTeam(title) {
  const plain = title.replace(/^\s*(?:(?:cancell?ed|updated) event|(?:synced |updated )?invitation|accepted|declined|tentative)\s*:\s*(?=.*\S@\S)/i, '')
    .replace(/\s*@\s[^@]*\([^()\s]+@[^()\s]+\)\s*$/, '').replace(/\s*\([^()\s]+@[^()\s]+\)\s*$/, '');
  const t = without(plain);
  if (t === title) return title;
  return t.replace(/\(\s*\)/g, '').replace(/\s*[-:\u2013]\s*(?=[):]|$)/g, '').replace(/\s+/g, ' ').trim() || 'Event';
}
/* when an event is, as a row keeps it */
const timesOf = (e, tz) => ({ starts_at: at(e.start, tz), ends_at: at(e.end || e.start, tz), all_day: allDay(e) });
function eventOf(c) { return (c && c.event) || c || {}; }

/* what the row holds from a group, a verdict and a match.
   place/deal: the matched place and its deal (or null); notes: [{ text, at }];
   existing: the stored row for this key, or null; market: the event's market or null. */
function buildRow(o) {
  const g = o.group, v = o.verdict, tz = o.tz || NEW_YORK;
  const copies = g.copies.map(eventOf);
  const first = copies.find(e => e.start) || copies[0];
  const plain = fewestTags(g.copies, c => eventOf(c).summary || '');
  const ends = copies.find(e => e.end) || {};
  const loc = (copies.find(e => e.location && String(e.location).trim()) || {}).location || null;
  const changed = copies.map(e => e.updated).filter(Boolean).sort().pop() || new Date().toISOString();
  const refs = {};
  g.copies.forEach(c => { refs[c.calendar + '/' + eventOf(c).id] = { calendar: c.calendar, eventId: eventOf(c).id }; });
  (g.siblings || []).forEach(s => { refs[s.calendar + '/' + s.eventId] = { calendar: s.calendar, eventId: s.eventId }; });
  const row = {
    event_key: g.key,
    copies: Object.keys(refs).map(k => refs[k]),
    title: forTeam(cleanTitle(String(eventOf(plain).summary || g.title || ''))),
    location: (loc && without(loc).trim()) || null,
    starts_at: at(first.start, tz),
    ends_at: at(ends.end, tz),
    all_day: allDay(first),
    kind: v.kind,
    cancelled: !!v.cancelled,
    market: o.market || null,
    agent_ids: o.agentIds || [],
    notes_feedback: o.notes || [],
    changed_at: new Date(changed).toISOString()
  };
  if (o.place) {
    row.place_id = o.place.id;
    row.property_id = o.deal ? o.deal.id : null;
    row.match_source = 'claude';
    row.matched_by = 'claude';
  } else {
    row.place_id = null; row.property_id = null; row.match_source = null; row.matched_by = null;
  }
  if (o.existing && o.existing.hidden_at) row.hidden_at = null;   // both readers, or Matt, now call it work: it shows again (0071)
  /* a person's link stands: Claude is never asked to place that event again, and its write leaves the link alone */
  if (o.existing && o.existing.match_source === 'person') {
    ['place_id', 'property_id', 'match_source', 'matched_by', 'market'].forEach(k => { delete row[k]; });
  }
  return row;
}

function createStore(client) {
  let rows = [];
  const find = key => rows.find(r => r.event_key === key) || null;
  return {
    async load() { rows = await client.select('calendar_events'); return rows; },
    rows: () => rows,
    byKey: find,
    rowOfCopy(calendar, eventId) { return rows.find(r => (r.copies || []).some(c => c.calendar === calendar && c.eventId === eventId)) || null; },

    async upsert(row) {
      const old = find(row.event_key);
      const out = await client.upsert('calendar_events', row, 'event_key');
      const saved = (out && out[0]) || Object.assign({}, old || {}, row);
      if (old) rows[rows.indexOf(old)] = saved; else rows.push(saved);
      /* the deal is set or changed: the event's feedback follows it */
      const was = old ? old.property_id || null : null, now = saved.property_id || null;
      if (now && now !== was) await client.rpc('move_feedback', { p_event_key: row.event_key, p_property: now });
      return saved;
    },

    async remove(key) {
      const old = find(key);
      if (!old) return false;
      await client.remove('calendar_events', { event_key: key });
      rows.splice(rows.indexOf(old), 1);
      return true;
    },

    async merge(op) {
      const old = find(op.key);
      if (!old) return false;
      if (Object.keys(op.patch).length) {
        const out = await client.update('calendar_events', { event_key: op.key }, op.patch);
        const saved = (out && out[0]) || Object.assign({}, old, op.patch);
        rows[rows.indexOf(old)] = saved;
        const was = old.property_id || null, now = saved.property_id || null;
        if (now && now !== was) await client.rpc('move_feedback', { p_event_key: op.key, p_property: now });
      }
      for (const k of op.absorbed) await this.remove(k);
      return true;
    },

    async patch(key, p) {
      const old = find(key);
      if (!old) return false;
      const out = await client.update('calendar_events', { event_key: key }, p);
      rows[rows.indexOf(old)] = (out && out[0]) || Object.assign({}, old, p);
      return true;
    },

    async setCopies(key, copies) {
      const old = find(key);
      if (!old) return false;
      const out = await client.update('calendar_events', { event_key: key }, { copies });
      rows[rows.indexOf(old)] = (out && out[0]) || Object.assign({}, old, { copies });
      return true;
    }
  };
}

module.exports = { forTeam, timesOf, createStore, buildRow, zonedMidnight, NEW_YORK };
