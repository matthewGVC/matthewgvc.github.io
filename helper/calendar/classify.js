/* ============================================================
   CALENDAR VERDICT — Claude decides which calendar events are work (stage 10, Task 4).

   Modelled on helper/folder-ai.js: the model's answers are JSON (a schema), and a missing
   Anthropic key means no verdict at all.

     makeAsk(cfg, { model, timeoutMs? }) → ask(prompt, schema) → the model's JSON, or null
                         when the config has no anthropicKey (the calendar job then returns
                         aborted: 'No Anthropic key in the helper config'). Each call has an
                         8-second timeout (the runner's budget is 10 s); a call that times out
                         throws "Claude didn't answer in time" and the caller leaves the group in
                         its queue. The model is an argument (default DEFAULT_MODEL, claude-sonnet-5-5,
                         picked by Task 10; see MODEL PICK below).
     await verdict({ ask, group, candidates }) → { work, kind, cancelled, place, sameEvent, agentInitials }
                         The prompt holds each copy's title, start, end and location, and the
                         candidate places' labels and addresses. NOTHING else: not the calendar's
                         name, guests, notes, organiser, creator or attachments (design 64).
                         place is an index into candidates, or -1.
     await notesFeedback({ ask, group, at? }) → [{ text, at }]
                         Only for a group already judged work. Sends the copies' notes together,
                         asks for the lines that are showing feedback, then DROPS any line the
                         code bars (money, credits, offers; see barred()) and any over 500
                         characters, and any line that isn't in the notes as written.
     createSeen(cfg)  → the seen cache (copies: '<calendar>/<eventId>' → { key, work }, the index copies.js reads), <home>\calendar-seen.json (title-free, see below).

   A group is { key, copies: [...] }; a copy is a Google event, or { calendar, event } as read.js
   returns it. Only the fields named above are ever read from it. A group with sameStart: true
   came from copies.js's same-start rule, and Claude is also asked whether its copies are one event.
   Nothing here talks to Google or requires google.js.

   MODEL PICK (2026-12-11, scripts/calendar-eval.js on 1,269 labelled groups from the dry read:
   916 work, 115 personal, 238 unsure; the bar is 0 personal judged work, work recall >= 95%,
   place accuracy >= 95%, cancelled 100%):
     claude-sonnet-5-5  0 of 115 | 98.5% (902/916) | 95.2% (872/916) | 100% (396/396)  PASSES, chosen
     claude-haiku-5-5   1 of 115 | 99.2% (909/916) | 99.0% (907/916) | 100% (396/396)  misses: a personal lunch judged work
   Haiku judged a lunch with one named person as work; the bar allows none. Sonnet's place misses are all
   "none" where the event names a building but not the unit. Rerun the eval after changing the prompt or the model.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');

const DEFAULT_MODEL = 'claude-sonnet-5-5';   // picked on real events, 2026-12-11 (see MODEL PICK in the header)
const TIMEOUT_MS = 8000;
const KINDS = ['listing_showing', 'buyer_showing', 'open_house', 'other_work'];
const MAX_LINE = 500;

/* ---------- the model ---------- */

function makeAsk(cfg, o) {
  if (!cfg || !cfg.anthropicKey) return null;
  o = o || {};
  const model = o.model || DEFAULT_MODEL;
  const timeoutMs = o.timeoutMs || TIMEOUT_MS;
  let client = null;
  return async function ask(prompt, schema) {
    let create = o.create;   // a stub in tests; never set in the job
    if (!create) {
      if (!client) {
        const A = require('@anthropic-ai/sdk');
        client = new (A.default || A)({ apiKey: cfg.anthropicKey });
      }
      create = (body, opts) => client.messages.create(body, opts);
    }
    const ctl = new AbortController();
    let timer;
    const timeout = new Promise((_, rej) => { timer = setTimeout(() => { ctl.abort(); rej(new Error("Claude didn't answer in time")); }, timeoutMs); });
    try {
      const res = await Promise.race([
        create({
          model,
          max_tokens: 1500,
          output_config: { effort: 'low', format: { type: 'json_schema', schema } },
          messages: [{ role: 'user', content: prompt }]
        }, { signal: ctl.signal, timeout: timeoutMs, maxRetries: 0 }),
        timeout
      ]);
      if (res.stop_reason === 'refusal') throw new Error('the model declined');
      const text = (res.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
      return JSON.parse(text);
    } finally { clearTimeout(timer); }
  };
}

/* ---------- reading a copy: only these four things ever go to Claude ---------- */

function eventOf(copy) { return (copy && copy.event) || copy || {}; }
function when(x) { return x && typeof x === 'object' ? (x.dateTime || x.date || '') : (x || ''); }
function view(copy) {
  const e = eventOf(copy);
  return { title: String(e.summary != null ? e.summary : e.title || ''), start: String(when(e.start)), end: String(when(e.end)), location: String(e.location || '') };
}
function notesOf(copy) { const e = eventOf(copy); return String(e.description != null ? e.description : e.notes || ''); }
function updatedOf(copy) { return String(eventOf(copy).updated || ''); }

const CANCELLED = /cancell?ed/i;

/* ---------- the verdict ---------- */

function schemaFor(group, candidates) {
  const props = {
    work: { type: 'string', enum: ['yes', 'no', 'unsure'], description: 'yes if this is real estate work (a showing, open house, tour, inspection, meeting about a listing or client); no if it is personal; unsure if you cannot tell.' },
    kind: { type: 'string', enum: KINDS, description: 'listing_showing: a showing of one of our own listings. buyer_showing: we take a buyer to see someone else\'s place. open_house. other_work: anything else that is work.' },
    cancelled: { type: 'boolean', description: 'True if the title says the event was cancelled.' },
    place: { type: 'integer', description: 'The number of the one candidate place the event is at, or -1 if none is clearly it.' },
    agentInitials: { type: 'string', description: 'The agent\'s initials as they appear in the title, or an empty string.' }
  };
  const required = ['work', 'kind', 'cancelled', 'place', 'agentInitials'];
  if (group && group.sameStart) { props.sameEvent = { type: 'boolean', description: 'True if all the copies listed are the same single event.' }; required.push('sameEvent'); }
  return { type: 'object', properties: props, required, additionalProperties: false };
}

function promptFor(group, candidates) {
  const copies = (group.copies || []).map((c, i) => {
    const v = view(c);
    return 'Copy ' + (i + 1) + ':\n  Title: ' + v.title + '\n  Start: ' + v.start + '\n  End: ' + v.end + '\n  Location: ' + v.location;
  });
  const places = (candidates || []).map((p, i) => i + ': ' + (p.label || '') + (p.address ? ' (' + p.address + ')' : ''));
  let s = 'A real estate team keeps one shared calendar. Decide whether the calendar event below is work for the team ' +
    '(a showing, an open house, a client tour, an inspection, a listing meeting) or personal (a dentist visit, a birthday, ' +
    'a school pickup, anything not about a property or client). If you cannot tell, answer unsure; never guess work.\n\n' +
    'The event' + (copies.length > 1 ? ' (the same event copied onto several calendars)' : '') + ':\n' + copies.join('\n') + '\n\n';
  if (group && group.sameStart) s += 'These copies start together but may be different events: say in sameEvent whether they are one event.\n\n';
  s += places.length
    ? 'Places it might be at (answer the number of the ONE that the title or location clearly names, or -1 if none is clearly it; the street and house number must agree, and the unit when the event names one):\n' + places.join('\n') + '\n\n'
    : 'There is no candidate place; answer place -1.\n\n';
  s += 'Also say: the kind of event, whether the title says it was cancelled, and the agent\'s initials if the title starts with or holds them (for example "KC").';
  return s;
}

async function verdict(o) {
  const candidates = o.candidates || [];
  const a = await o.ask(promptFor(o.group, candidates), schemaFor(o.group, candidates)) || {};
  const work = ['yes', 'no', 'unsure'].indexOf(a.work) === -1 ? 'unsure' : a.work;
  const idx = Number.isInteger(a.place) && a.place >= 0 && a.place < candidates.length ? a.place : -1;
  const titles = (o.group.copies || []).map(c => view(c).title);
  return {
    work,
    kind: KINDS.indexOf(a.kind) === -1 ? 'other_work' : a.kind,
    cancelled: a.cancelled === true || titles.some(t => CANCELLED.test(t)),   // the title is the one place a cancellation shows
    place: idx,
    sameEvent: o.group.sameStart ? a.sameEvent === true : true,
    agentInitials: typeof a.agentInitials === 'string' ? a.agentInitials.trim().toUpperCase().slice(0, 4) : ''
  };
}

/* ---------- feedback in the notes ---------- */

/* a line about money, credits, offers or the ask never reaches the database (decision 76) */
function barred(line) {
  if (/\$/.test(line)) return true;
  if (/\b\d[\d,.]*\s*(?:k|m|mil|mill|million|thousand)\b/i.test(line)) return true;
  if (/\b\d{1,3}(?:,\d{3}){2,}\b|\b\d{6,}\b/.test(line)) return true;
  return /\b(?:price\w*|credit\w*|commission\w*|offer\w*|ask\w*|accept\w*)\b/i.test(line);
}

const FEEDBACK_SCHEMA = {
  type: 'object',
  properties: { lines: { type: 'array', items: { type: 'string' }, description: 'Each line that is showing feedback, copied exactly as written.' } },
  required: ['lines'],
  additionalProperties: false
};

function oneLine(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }

async function notesFeedback(o) {
  const seen = new Set(), notes = [];
  (o.group.copies || []).forEach(c => { const n = notesOf(c).trim(); if (n && !seen.has(n)) { seen.add(n); notes.push(n); } });
  if (!notes.length) return [];
  const all = notes.join('\n');
  const prompt = 'These are the notes of a real estate showing, copied from the team\'s calendar. Some lines are feedback from ' +
    'the showing (what the visitors said or thought about the place). Give back ONLY those lines, copied exactly as written, one ' +
    'per item. Leave out everything else: instructions, access codes, names and phone numbers on their own, directions, and ' +
    'anything about money. If there is no feedback, give an empty list.\n\nNotes:\n' + all;
  const a = await o.ask(prompt, FEEDBACK_SCHEMA);
  const lines = a && Array.isArray(a.lines) ? a.lines : [];
  const have = oneLine(all);
  const at = o.at || (o.group.copies || []).map(updatedOf).filter(Boolean).sort().pop() || new Date().toISOString();
  const out = [];
  lines.forEach(l => {
    const t = oneLine(l);
    if (!t || t.length > MAX_LINE || barred(t) || have.indexOf(t) === -1) return;   // not in the notes: invented, so dropped
    if (!out.some(x => x.text === t)) out.push({ text: t, at });
  });
  return out;
}

/* ---------- the seen cache: <home>\calendar-seen.json, no titles ---------- */

/* groups   key → { changedAt, work, at }          what Claude said, and when its copies last changed
   copies   '<calendar>/<eventId>' → { key, work }  so a changed copy finds its unchanged siblings
   answers  key → 'work' | 'personal'               Matt's answers on the review list
   A group whose copies' `updated` are all at or before its stored changedAt isn't asked again. */
function seenFile(cfg) { return cfg.calendarSeenFile || path.join(cfg.home || '', 'calendar-seen.json'); }

function createSeen(cfg, o) {
  const file = seenFile(cfg);
  const clock = (o && o.now) || (() => new Date().toISOString());
  let data = { groups: {}, copies: {}, answers: {} };
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (d && typeof d === 'object') data = { groups: d.groups || {}, copies: d.copies || {}, answers: d.answers || {} };
  } catch (e) { /* none yet, or unreadable: start again */ }

  const changedAtOf = group => (group.copies || []).map(updatedOf).filter(Boolean).sort().pop() || '';
  return {
    file,
    /* the cache's entry, with Matt's answer applied to an unsure one */
    get(key) {
      const e = data.groups[key];
      if (!e) return null;
      const ans = data.answers[key];
      return Object.assign({}, e, { work: e.work === 'unsure' && ans ? (ans === 'work' ? 'yes' : 'no') : e.work, answered: ans || null });
    },
    fresh(group) {
      const e = data.groups[group.key];
      if (!e) return false;
      return (group.copies || []).every(c => !updatedOf(c) || updatedOf(c) <= e.changedAt);
    },
    record(group, work) {
      data.groups[group.key] = { changedAt: changedAtOf(group), work, at: clock() };
      (group.copies || []).forEach(c => {
        const e = eventOf(c), cal = c.calendar || '';
        if (e.id) data.copies[cal + '/' + e.id] = { key: group.key, work };
      });
      /* copies of the group that did not change (copies.js siblings) belong to it too */
      (group.siblings || []).forEach(s => { data.copies[s.calendar + '/' + s.eventId] = { key: group.key, work }; });
    },
    answer(key, ans) { if (ans === 'work' || ans === 'personal') data.answers[key] = ans; },
    forget(key) { delete data.groups[key]; },
    /* a copy was deleted in Google: its index entry goes, and the group with it when no copy is left */
    dropCopy(calendar, eventId) {
      const ref = calendar + '/' + eventId, hit = data.copies[ref];
      if (!hit) return null;
      delete data.copies[ref];
      if (!Object.keys(data.copies).some(r => data.copies[r].key === hit.key)) delete data.groups[hit.key];
      return hit.key;
    },
    hasCopies(key) { return Object.keys(data.copies).some(r => data.copies[r].key === key); },
    /* '<calendar>/<eventId>' → { key, work }, for copies.js's `known` */
    copyIndex() { return data.copies; },
    answers() { return data.answers; },
    /* Matt's answers are written by the review routes while a run may hold this object: the file's
       answers are kept, ours win only where we set one */
    save() {
      try {
        const d = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (d && d.answers) data.answers = Object.assign({}, d.answers, data.answers);
      } catch (e) { /* none yet */ }
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(data));
      fs.renameSync(tmp, file);
    }
  };
}

module.exports = { makeAsk, verdict, notesFeedback, createSeen, seenFile, promptFor, schemaFor, barred, view, DEFAULT_MODEL, TIMEOUT_MS, KINDS };
