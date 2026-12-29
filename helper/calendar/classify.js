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

   PROMPT 2 (2026-12-11, PROMPT_VERSION 2): the live job answered unsure about half the time, even for team meetings, webinars,
   attorneys and vendors, so the prompt now says what work and personal are for a real estate team and keeps unsure for titles that
   point neither way. Eval on the same 1,269 labels with one label corrected (a rehearsal for a team webinar was labelled personal;
   it is work), claude-sonnet-5-5, PASSES: personal judged work 0 of 114; work recall 100% (917/917; was 98.4%); place 99.5%
   (912/917; was 95.1%); cancelled 100%; work-labelled groups judged unsure 0 of 917 (was 15 of 916).
   Holdout (250 groups not in any labels file, weighted to personal-looking titles, labelled by hand): 0 of 49 personal judged
   work, 1 judged unsure; 2 of 189 work judged personal (a client breakfast, a "televisit"), 1 unsure; of 12 ambiguous ones 8 yes, 2 no, 2 unsure.
   TWO READINGS (2026-12-29): the same question, asked another day through the PC's Claude Code, had claude-sonnet-5-5 judge
   4 of the 112 personal-labelled groups work (0 of 114 on 2026-12-11), one of them clearly personal. So one reading is not enough:
   what it calls work is read again by SECOND_MODEL, given the event alone and never the first answer, and only an
   event both call work is stored (job.js readTwice). Of those 4, the two called work both have doubtful labels.

   An unsure cached under an older PROMPT_VERSION is asked again (createSeen.staleUnsure; job.js re-queues it from Matt's review list).
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path'), crypto = require('crypto');

const DEFAULT_MODEL = 'claude-sonnet-5-5';   // picked on real events, 2026-12-11 (see MODEL PICK in the header)
const SECOND_MODEL = 'claude-opus-5-6', SECOND_TIMEOUT_MS = 20000;   // reads again what the first calls work (TWO READINGS in the header)
const PROMPT_VERSION = 2;   // bump when the prompt changes enough that an old "unsure" should be asked again
const TIMEOUT_MS = 8000;
const KINDS = ['listing_showing', 'buyer_showing', 'open_house', 'other_work'];
const MAX_LINE = 500;

/* ---------- the model ---------- */

const unusable = message => Object.assign(new Error(message), { unusable: true });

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
        }, { signal: ctl.signal, timeout: timeoutMs + 1000, maxRetries: 0 }),   // the SDK's own timer is the later one, so ours ("in time") is the one that fires
        timeout
      ]);
      /* an answer that can't be used (declined, cut off, or not the JSON asked for) is marked `unusable`:
         asking again would give the same, so the job files the event as unsure instead of failing the run */
      if (res.stop_reason === 'refusal') throw unusable('the model declined');
      if (res.stop_reason === 'schema_enforcement_failed') throw unusable('the model\'s answer did not fit the question');
      if (res.stop_reason === 'max_tokens') throw unusable('the model\'s answer was cut off');
      const text = (res.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
      try { return JSON.parse(text); } catch (e) { throw unusable('the model\'s answer could not be read'); }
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

/* the kind, once the event is tied to a deal. Claude sees titles, not whose listing it is, so it called showings of our
   own listings "buyer_showing" (2 of the first 8 stored), and a final walk-through a showing. The deal and the title settle it:
   a closing, inspection or final walk-through is never a showing; at a home we list, a showing is ours and
   "O/H", "OHBA" or "open house" is an open house. */
const bare = t => String(t || '').replace(/\[[^\]]*\]/g, ' ').replace(/^\s*cancell?ed(?: event)?\s*[-:]\s*/i, '').replace(/^\s*[A-Z]{2}(?:\s*\/\s*[A-Z]{2})*\s*[-:]?\s+/, '').trim();
function kindFor(kind, titles, deal, ours) {
  const all = (titles || []).map(bare), t = all.join(' \n ');
  if (/\bfinal ?walk[\s-]?through|^closing\b|- closing$|\binspection\b/im.test(t)) return 'other_work';
  /* only a home we were listing that day: one we sold years ago is someone else's now */
  if (!deal || (deal.side || 'list') === 'buy') return kind;
  if (ours === false) return kind === 'listing_showing' ? 'buyer_showing' : kind;
  if (/\b(?:flyers?|signs?|sheets?|print\w*|supplies|pick ?up|drop ?off|prep\w*)\b/i.test(t)) return kind;   // getting ready for one
  if (all.some(x => /^(?:O\/H|OHBA|open house)\b/i.test(x)) || (/_showing$/.test(kind) && /\bopen house\b/i.test(t))) return 'open_house';
  if (ours === null) return kind;   // our records don't say whether we were listing it then: what the title says stands
  if (kind === 'buyer_showing' || (kind === 'other_work' && all.some(x => /^showing\b/i.test(x)))) return 'listing_showing';
  return kind;
}

/* ---------- the verdict ---------- */

function schemaFor(group, candidates) {
  const props = {
    work: { type: 'string', enum: ['yes', 'no', 'unsure'], description: 'yes if this is work for a real estate team (showings, open houses, closings, inspections, walkthroughs, listing appointments, meetings about the team\'s business, vendors at a property, clients or prospects); no if it is the person\'s own life; unsure only if the title genuinely points neither way.' },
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
  let s = 'This is the calendar of one agent on a real estate team (residential sales, rentals and new developments). ' +
    'Decide whether the event below is work or personal.\n\n' +
    'These are WORK: showings, open houses, tours, closings, inspections, appraisals and walkthroughs; listing appointments; ' +
    'meetings about the team\'s business (the team, marketing, content, social media, a development or building project, ' +
    'webinars and presentations, attorneys, due diligence, reviews, trainings, planning); a vendor or contractor at a property ' +
    '(a landscaper, photographer, stager, cleaner, mover, repair); and meetings with clients, prospects, buyers, sellers, ' +
    'other agents or lenders, including "meet with <name>" or a call with a person about a deal (but a meal is not a meeting: see below). ' +
    'A title that names a building, ' +
    'a street address or a development is nearly always work.\n\n' +
    'These are PERSONAL: the person\'s own life: health (doctor, dentist, therapy), family and kids (school, pickup, birthdays), ' +
    'meals (breakfast, lunch, dinner, drinks, coffee) with a named person, even a colleague, client or contact, unless the title also says ' +
    'a business purpose such as a work session, a review, or a property; pickups, drop-offs, deliveries and errands (even when a person or company is named) unless the title ' +
    'names a property address or a listing; parties, socials and other social events; travel and vacations; the gym; and personal appointments ' +
    'or notes to oneself (a reminder to ask, call or tell someone something) that name no property, client or project.\n\n' +
    'Answer unsure ONLY when the title genuinely points neither way, for example "Busy", "Hold", a bare first name, a single word with no ' +
    'context, or an event that is equally likely a business gathering or a social one (a "lunch and learn"). If the title fits one of the work kinds above, answer yes; if it fits a personal one, answer no. Do not answer unsure just because ' +
    'you cannot be certain: pick the likelier side. But a personal event must never be called work.\n\n' +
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
/* who the visitors are is theirs: a sentence that names family, a school or a move is left out, whatever Claude gave back */
const PRIVATE = /\b(?:husband|wife|boyfriend|girlfriend|fianc\w*|spouse|sons?|daughters?|child(?:ren)?|kids?|teen\w*|mother|father|mom|dad|parents?|mother-in-law|pregnan\w*|divorc\w*|widow\w*|relocat\w*|school|famil(?:y|ies)(?! room))\b/i;
function barred(line) {
  if (PRIVATE.test(line) || /\block[\s-]?box(?:es)?\b/i.test(line) || (/\b(?:codes?|pin|keypad|passcode|combo|combination)\b/i.test(line) && /\d/.test(line))) return true;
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
    'per item. Leave out everything else: instructions, access codes, names and phone numbers on their own, directions, ' +
    'anything about money, and anything about the visitors themselves (their family, who else is coming to see it, age, health, school, work, ' +
    'where they live or are moving from): keep only the part of the sentence about the home. If there is no feedback, give an empty list.\n\nNotes:\n' + all;
  const a = await o.ask(prompt, FEEDBACK_SCHEMA);
  const lines = a && Array.isArray(a.lines) ? a.lines : [];
  const have = oneLine(all);
  const at = o.at || (o.group.copies || []).map(updatedOf).filter(Boolean).sort().pop() || new Date().toISOString();
  const out = [];
  [].concat(...lines.map(l => (PRIVATE.test(l) ? oneLine(l).split(/(?<=[.!?])\s+/) : [l]))).forEach(l => {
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
   answeredAs  key → a hash of the title and place he answered about: "work" is for that title only (answerFor)
   A group whose copies' `updated` are all at or before its stored changedAt isn't asked again. */
function seenFile(cfg) { return cfg.calendarSeenFile || path.join(cfg.home || '', 'calendar-seen.json'); }

/* the title and place Matt's review list shows for a group (review.js addUnsure), and their hash */
function shownAs(group) {
  const evs = (group.copies || []).map(eventOf);
  return { title: String(group.title || (evs[0] || {}).summary || ''), location: String((evs.find(e => e.location) || {}).location || '') };
}
const asHash = (title, location) => crypto.createHash('sha1').update(JSON.stringify([String(title || ''), String(location || '')])).digest('hex').slice(0, 16);

function createSeen(cfg, o) {
  const file = seenFile(cfg);
  const clock = (o && o.now) || (() => new Date().toISOString());
  let data = { groups: {}, copies: {}, answers: {}, series: {}, seriesNotes: {}, half: {}, answeredAs: {} };
  const mine = { answers: {}, answeredAs: {} };   // set through this object: these win over the file's when saving
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (d && typeof d === 'object') data = { groups: d.groups || {}, copies: d.copies || {}, answers: d.answers || {}, series: d.series || {}, seriesNotes: d.seriesNotes || {}, half: d.half || {}, answeredAs: d.answeredAs || {} };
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
    /* an unsure answer given under an older prompt, that Matt has not answered since */
    staleUnsure(key) {
      const e = data.groups[key];
      return !!e && e.work === 'unsure' && (e.v || 0) < PROMPT_VERSION && !data.answers[key];
    },
    fresh(group) {
      const e = data.groups[group.key];
      if (!e) return false;
      /* an unsure answer given under an older prompt is asked again, unless Matt has since answered it */
      if (this.staleUnsure(group.key)) return false;
      return (group.copies || []).every(c => !updatedOf(c) || updatedOf(c) <= e.changedAt);
    },
    record(group, work) {
      data.groups[group.key] = { changedAt: changedAtOf(group), work, at: clock(), v: PROMPT_VERSION };
      (group.copies || []).forEach(c => {
        const e = eventOf(c), cal = c.calendar || '';
        if (e.id) data.copies[cal + '/' + e.id] = { key: group.key, work };
      });
      /* copies of the group that did not change (copies.js siblings) belong to it too */
      (group.siblings || []).forEach(s => { data.copies[s.calendar + '/' + s.eventId] = { key: group.key, work }; });
    },
    /* as: { title, location } he was shown */
    answer(key, ans, as) {
      if (ans !== 'work' && ans !== 'personal') return;
      data.answers[key] = mine.answers[key] = ans;
      data.answeredAs[key] = mine.answeredAs[key] = as ? asHash(as.title, as.location) : null;
    },
    /* Matt's answer to this very event, or null. "Work" lets a title onto the page without two readings, so it holds only for the
       title and place he saw; one from before those were kept holds while no copy has changed. "Personal" always holds */
    answerFor(group) {
      const ans = data.answers[group.key], as = data.answeredAs[group.key];
      if (ans !== 'work') return ans || null;
      const shown = shownAs(group);
      return (as ? as === asHash(shown.title, shown.location) : !!data.groups[group.key] && this.fresh(group)) ? 'work' : null;
    },
    forget(key) { delete data.groups[key]; },
    /* a copy was deleted in Google: its index entry goes, and the group with it when no copy is left */
    dropCopy(calendar, eventId) {
      const ref = calendar + '/' + eventId, hit = data.copies[ref];
      if (!hit) return null;
      delete data.copies[ref];
      if (!Object.keys(data.copies).some(r => data.copies[r].key === hit.key)) delete data.groups[hit.key];
      return hit.key;
    },
    /* two stored rows became one (store.merge): the absorbed key's copies, answer and group now belong to the survivor.
       refs: every copy the survivor holds, so none is left pointing at a key that no longer exists */
    rekey(from, to, refs) {
      if (from !== to) {
        if (data.groups[from]) { if (!data.groups[to]) data.groups[to] = data.groups[from]; delete data.groups[from]; }
        if (data.answers[from]) {
          if (!data.answers[to]) { data.answers[to] = mine.answers[to] = data.answers[from]; data.answeredAs[to] = mine.answeredAs[to] = data.answeredAs[from] || null; }
          delete data.answers[from]; delete data.answeredAs[from];
        }
        Object.keys(data.copies).forEach(r => { if (data.copies[r].key === from) data.copies[r] = Object.assign({}, data.copies[r], { key: to }); });
      }
      (refs || []).forEach(r => { const e = data.copies[r]; data.copies[r] = { key: to, work: (e && e.work) || 'yes' }; });
    },
    hasCopies(key) { return Object.keys(data.copies).some(r => data.copies[r].key === key); },
    /* '<calendar>/<eventId>' → { key, work }, for copies.js's `known` */
    /* one answer per repeating meeting (job.js seriesVerdict): { work, kind, cancelled, placeId, agentInitials }, title-free;
       an answer given under an older prompt is not used */
    series(key) { const e = data.series[key]; return e && e.v === PROMPT_VERSION ? e : null; },
    recordSeries(key, v) { data.series[key] = Object.assign({}, v, { v: PROMPT_VERSION, at: clock() }); },
    /* a first reading that said work and waits for its second (job.js readTwice), by a hash of the question, so no title:
       { v, tries, at }. Kept for a week, then the event is read afresh */
    half(id) { return data.half[id] || null; },
    recordHalf(id, v) { data.half[id] = { v, tries: 0, at: clock() }; },
    halfFailed(id) { const h = data.half[id]; return h ? ++h.tries : 0; },
    dropHalf(id) { delete data.half[id]; },
    /* the notes of a repeating meeting already asked about, by hash (job.js readyWork): the newest 20 per series */
    notesAsked(key, hash) { return (data.seriesNotes[key] || []).indexOf(hash) !== -1; },
    recordNotes(key, hash) { const l = (data.seriesNotes[key] || []).filter(h => h !== hash); l.push(hash); data.seriesNotes[key] = l.slice(-20); },
    copyIndex() { return data.copies; },
    answers() { return data.answers; },
    /* Matt's answers are written by the review routes while a run may hold this object: the file's
       answers are kept (a newer one of his over the one read at the start), ours win only where we set one */
    save() {
      try {
        const d = JSON.parse(fs.readFileSync(file, 'utf8'));
        ['answers', 'answeredAs'].forEach(k => { if (d && d[k]) data[k] = Object.assign({}, data[k], d[k], mine[k]); });
      } catch (e) { /* none yet */ }
      const old = Date.parse(clock()) - 7 * 24 * 3600 * 1000;
      Object.keys(data.half).forEach(id => { if (!(Date.parse(data.half[id].at) > old)) delete data.half[id]; });
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(data));
      fs.renameSync(tmp, file);
    }
  };
}

module.exports = { CANCELLED, makeAsk, verdict, kindFor, notesFeedback, createSeen, shownAs, seenFile, promptFor, schemaFor, barred, view, DEFAULT_MODEL, SECOND_MODEL, SECOND_TIMEOUT_MS, PROMPT_VERSION, TIMEOUT_MS, KINDS };
