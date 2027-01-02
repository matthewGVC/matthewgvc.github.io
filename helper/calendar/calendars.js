/* ============================================================
   WHICH CALENDARS THE HELPER READS, AND WHOSE THEY ARE (stage 10, Task 3).

   info@ owns one calendar per market and one per person. This file is the
   list: names only, no Google ids, no emails.

     PEOPLE   calendar name → { market, rosterId }
              market: 'NYC' | 'NJ' | 'FL' | null; rosterId: an id from assets/js/roster.js, or null.
              Market-only calendars (NYC - All) have no person; GVC - Master has neither.
              A founder's calendar (GVC - John, DE - John) names John and NO market,
              because the roster gives founders none; such an event takes its
              place's market, else none.
     SKIP     calendars never read: names, and Google's own holiday and birthday kinds
     known(name)        → true when PEOPLE has it
     skipped(entry)     → true for a calendar-list entry on SKIP or of a skipped kind
     calendarName(entry)→ the name the person sees (their own rename first)
     eventMarket({ placeMarket, copyCalendars, agentIds }) → the event's market, or null

   PEOPLE was completed from the dry read of 2026-12-11 (helper/calendar/dry-read.js lists
   every calendar name info@ has). A calendar named in neither PEOPLE nor SKIP is not
   read; its name waits on the Calendar page for Matt's Read or Skip.
   Only roster ids go in; the tests check each against the roster.
   ============================================================ */
'use strict';

const { roster } = require('../roster.js');

const PEOPLE = {
  'NYC - All':    { market: 'NYC', rosterId: null },
  'NJ - All':     { market: 'NJ',  rosterId: null },
  'FL - All':     { market: 'FL',  rosterId: null },
  'GVC - Master': { market: null,  rosterId: null },
  'NYC - Katie':  { market: 'NYC', rosterId: 'katie-cook' },
  'NYC - Gary':   { market: 'NYC', rosterId: 'gary-kasparov' },
  'GVC - John':   { market: null,  rosterId: 'john-gasdaska' },
  'DE - John':    { market: null,  rosterId: 'john-gasdaska' },
  'NJ - James':   { market: 'NJ',  rosterId: 'james-huber' },
  'DE - Katie':   { market: 'NYC', rosterId: 'katie-cook' },
  'NYC - Ayuen':  { market: 'NYC', rosterId: 'ayuen-gai' },
  'DE - Ayuen':   { market: 'NYC', rosterId: 'ayuen-gai' },
  'DE - Gary':    { market: 'NYC', rosterId: 'gary-kasparov' },
  'NYC - Nicole': { market: 'NYC', rosterId: 'nicole-sobol' },
  'DE - Nicole S':{ market: 'NYC', rosterId: 'nicole-sobol' },
  'DE - James':   { market: 'NJ', rosterId: 'james-huber' },
  'NJ - George':  { market: 'NJ', rosterId: 'george-putykewycz' },
  'NJ - Marli':   { market: 'NJ', rosterId: 'marli-silver' },
  'DE - Marli':   { market: 'NJ', rosterId: 'marli-silver' },
  'FL - Nicole':  { market: 'FL', rosterId: 'nicole-melveney' },
  'DE - Nicole':  { market: 'FL', rosterId: 'nicole-melveney' },
  'FL - Karl':    { market: 'FL', rosterId: 'karl-brisard' },
  'DE - Karl':    { market: 'FL', rosterId: 'karl-brisard' },
  'GVC - TJ':     { market: null, rosterId: 'tj-verdiglione' },
  'DE - TJ':      { market: null, rosterId: 'tj-verdiglione' },
  'GVC - Jonathan':{ market: null, rosterId: 'jonathan-conlon' },
  'DE - Jonathan':{ market: null, rosterId: 'jonathan-conlon' },
  'GVC - Karen':  { market: null, rosterId: 'karen-conlon' }
};

/* Colorado isn't one of our markets; the rest aren't on the roster or hold no events */
const SKIP = {
  names: [
    'CO - All', 'CO - Sydney', 'CO - Matthew', 'CO - Ilin',   /* Colorado */
    'Time Off & Holidays', 'NYC - Historic',                  /* not work dates; empty */
    'DE - Jessica',    /* Jessica Wolf, a past team member (roster: past) */
    'DE - Alexandra',  /* Alexandra Lynch, inactive for us, not on the roster */
    'GVC - Eric'       /* not on the roster */
  ],
  /* Google's own calendars: holidays, birthdays, contacts, week numbers */
  idPatterns: [/#holiday@group\.v\.calendar\.google\.com$/i, /^addressbook#contacts@group\.v\.calendar\.google\.com$/i, /#weeknum@group\.v\.calendar\.google\.com$/i]
};

const MARKETS = ['NYC', 'NJ', 'FL'];

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const known = name => has(PEOPLE, name);

function calendarName(entry) { return String((entry && (entry.summaryOverride || entry.summary)) || '').trim(); }

function skipped(entry) {
  const name = calendarName(entry), id = String((entry && entry.id) || '');
  if (SKIP.names.indexOf(name) !== -1) return true;
  return SKIP.idPatterns.some(re => re.test(id));
}

/* An event's market, in order: its matched place's market, else the market of any
   copy's calendar, else its agent's market from the roster; none when none say. */
function eventMarket(o) {
  o = o || {};
  if (MARKETS.indexOf(o.placeMarket) !== -1) return o.placeMarket;
  const names = o.copyCalendars || [];
  for (let i = 0; i < names.length; i++) {
    const p = known(names[i]) ? PEOPLE[names[i]] : null;
    if (p && p.market) return p.market;
  }
  const people = roster();
  const ids = o.agentIds || [];
  for (let i = 0; i < ids.length; i++) {
    const r = people.find(x => x.id === ids[i]);
    if (r && MARKETS.indexOf(r.market) !== -1) return r.market;
  }
  /* last, the state in a full address: "712 Any Dr, Brielle, NJ 08730" */
  const st = (o.locations || []).map(l => /,\s*(NY|NJ|FL)\s+\d{5}\b/.exec(String(l || ''))).find(Boolean);
  return st ? { NY: 'NYC', NJ: 'NJ', FL: 'FL' }[st[1]] : null;
}

module.exports = { PEOPLE, SKIP, known, skipped, calendarName, eventMarket, MARKETS };
