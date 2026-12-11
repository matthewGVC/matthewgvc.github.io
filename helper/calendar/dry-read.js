/* ============================================================
   THE DRY READ (stage 10, Task 3): count what the calendars hold, store nothing.

     node helper/calendar/dry-read.js

   A full read of every calendar info@ has (except Google's own and the skip list),
   with no Claude and no database. It writes two files into exports\ , each named
   with the date and time and never overwriting an older one (both stay out of git):

     calendar-dry-read-<date>-<time>.md      counts only: every calendar name (so
                                             calendars.js PEOPLE can be completed),
                                             events and copies per calendar, showings by
                                             market, blank locations, cancelled words
     calendar-sample-<date>-<time>.jsonl     title, time, location, calendar name for the
                                             calendars PEOPLE knows (no notes, no guests),
                                             the set Task 10 labels

   Sign in first (node helper/calendar/sign-in.js <client.json>). Needs the sign-in
   file; reads only.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const { PEOPLE, known, skipped, calendarName } = require('./calendars.js');
const { readFull } = require('./read.js');
const { group } = require('./copies.js');

const SHOWING = /show(ing)?/i, CANCELLED = /cancel+ed/i;
const startOf = e => (e.start && (e.start.dateTime || e.start.date)) || '';

function stamp(d) {
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
}

/* opens a new file; if the name is taken, adds -2, -3 … so nothing is ever overwritten */
function writeNew(dir, base, ext, text) {
  fs.mkdirSync(dir, { recursive: true });
  for (let n = 1; ; n++) {
    const file = path.join(dir, base + (n > 1 ? '-' + n : '') + ext);
    try { fs.writeFileSync(file, text, { flag: 'wx' }); return file; }
    catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
}

/* the numbers: perCalendar [{ name, known, skipped, events }] */
function summarize(perCalendar) {
  const rows = perCalendar.map(c => ({ name: c.name, known: c.known, market: known(c.name) ? PEOPLE[c.name].market : null, skipped: c.skipped, events: c.events.length,
    showings: c.events.filter(e => SHOWING.test(e.summary || '')).length }));
  const read = perCalendar.filter(c => !c.skipped);
  const changed = [];
  read.forEach(c => c.events.forEach(e => { if (e.status !== 'cancelled') changed.push({ calendar: c.name, event: e }); }));
  const groups = group(changed, {});
  const byMarket = {};
  let blank = 0, cancelled = 0;
  groups.forEach(g => {
    const title = g.title;
    if (!SHOWING.test(title)) return;
    const mk = g.copies.map(c => (PEOPLE[c.calendar] || {}).market).find(Boolean) || 'none';
    byMarket[mk] = (byMarket[mk] || 0) + 1;
    if (!g.copies.some(c => c.event.location && String(c.event.location).trim())) blank++;
    if (CANCELLED.test(title)) cancelled++;
  });
  return { rows, copies: changed.length, groups: groups.length, showingGroups: Object.keys(byMarket).reduce((a, k) => a + byMarket[k], 0),
    byMarket, blank, cancelled, multi: groups.filter(g => g.copies.length > 1).length };
}

function report(s, when) {
  const L = [];
  L.push('# Calendar dry read, ' + when.toISOString(), '', 'Counts only. Nothing was stored and Claude was not asked.', '');
  L.push('## Calendars (' + s.rows.length + ')', '', '| Calendar | In PEOPLE | Market | Events read | With "showing" in the title |', '| --- | --- | --- | --- | --- |');
  s.rows.forEach(r => L.push('| ' + r.name + ' | ' + (r.skipped ? 'skipped' : r.known ? 'yes' : 'NO (add it, or Skip it)') + ' | ' + (r.market || '') + ' | ' + (r.skipped ? '(not read)' : r.events) + ' | ' + (r.skipped ? '' : r.showings) + ' |'));
  L.push('', '## Events', '', '- Copies read (not cancelled): ' + s.copies, '- Events after copies are joined: ' + s.groups, '- Of those, made from more than one copy: ' + s.multi,
    '- Events with "showing" in the title: ' + s.showingGroups, '- Showings with a blank location: ' + s.blank, '- Showings with a cancelled word in the title: ' + s.cancelled, '', '### Showings by market', '');
  Object.keys(s.byMarket).sort().forEach(k => L.push('- ' + k + ': ' + s.byMarket[k]));
  return L.join('\n') + '\n';
}

async function run(o) {
  const cal = o.cal, now = o.now || new Date(), outDir = o.outDir;
  const list = await cal.calendars();
  const perCalendar = [];
  const seenNames = {};
  for (const entry of list) {
    const name = calendarName(entry);
    if (!name || seenNames[name]) continue;
    seenNames[name] = true;
    if (skipped(entry)) { perCalendar.push({ name, known: known(name), skipped: true, events: [] }); continue; }
    const r = await readFull(cal, entry.id, { now: now.getTime() });
    perCalendar.push({ name, known: known(name), skipped: false, events: r.items });
  }
  const s = summarize(perCalendar);
  const sample = [];
  perCalendar.filter(c => c.known).forEach(c => c.events.forEach(e => {
    if (e.status === 'cancelled') return;
    sample.push(JSON.stringify({ calendar: c.name, title: e.summary || '', start: startOf(e), end: (e.end && (e.end.dateTime || e.end.date)) || '', location: e.location || '' }));
  }));
  const base = stamp(now);
  const md = writeNew(outDir, 'calendar-dry-read-' + base, '.md', report(s, now));
  const jl = writeNew(outDir, 'calendar-sample-' + base, '.jsonl', sample.join('\n') + (sample.length ? '\n' : ''));
  return { summary: s, files: [md, jl] };
}

async function main() {
  const cfg = require('../config.js').loadConfig();
  const { createCalendar } = require('./google.js');
  const cal = createCalendar(cfg);
  if (!cal.ready()) throw new Error('Not signed in to the calendar yet. Run node helper/calendar/sign-in.js <client.json> first.');
  const r = await run({ cal, outDir: path.join(__dirname, '..', '..', 'exports') });
  console.log('Wrote:\n  ' + r.files.join('\n  '));
}

if (require.main === module) main().catch(e => { console.log(e.message); process.exit(1); });

module.exports = { run, summarize, report, writeNew, stamp };
