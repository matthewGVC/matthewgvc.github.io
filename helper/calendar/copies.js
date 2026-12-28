/* ============================================================
   COPIES BECOME ONE EVENT (stage 10, Task 3).

   The same showing sits on several calendars ("[DE] … [DE - John] [GVC - John]",
   and again under the plain title). Before Claude sees anything the copies are
   joined into one group, by these rules and no others:

     1. the same instance key: Google's iCalUID plus the instance's original
        start (never the bare iCalUID: with repeating events split into single
        ones every instance shares it); with no iCalUID, "<calendar>/<event id>"
     2. a copy the job already holds (its calendar and event id), or whose instance
        key is a stored row's event_key, joins that row's group
     3. the same start (ends may differ: one copy is often booked shorter) and the same title once [tags] and leading
        initials are taken off (for comparing only), and the same place: two
        locations that clearly name different places keep two showings apart; see
        locationsFit below (online links, a trailing ", USA" and a blank place never do).
        A title that is empty once stripped never groups by this rule.

   Two different showings at the same start stay two groups. Where that leaves
   two groups at one start that might be one (neither location says otherwise),
   each is marked sameStart: true (the name classify.js's verdict() asks sameEvent by) and
   lists the other groups' keys in sameStartWith, so Claude is asked just those.

     instanceKey(calendar, event)
     stripTitle(title)
     locTokens(location) → the street words of a location (links and ", USA" taken off); locationsFit(a, b)
     cleanTitle(title)   → the title with the calendar sync's own tags taken off (see below)
     planTidy(rows, feedbackKeys) → what the one-time cleanup of stored rows would do (see job.js)
     group(changed, known) → [{ key, known, copies, siblings, title, work, sameStart, sameStartWith }]

   changed: [{ calendar, event }] (event as Google gave it)
   known:   { rows: [calendar_events rows (event_key, copies, title, starts_at, ends_at, all_day)],
              index: calendar-seen.json's copy index { "<calendar>/<event id>": { key, work } } }  (classify.js createSeen().copyIndex())
   key      the group's event_key: a stored row's key stays with the group even when the
            copy that supplied it is gone; a new group takes its first copy's instance key.
   copies   the changed copies; siblings: the known copies that did not change ({ calendar, eventId }).
   title    the title of the copy with the fewest [tags], with the sync's own tags taken off (cleanTitle).
   work     the cached verdict of the group ('yes' | 'no' | 'unsure'), if the index holds one, else null.
   ============================================================ */
'use strict';

const Cal = require('./calendars.js');

const when = t => (t && (t.dateTime || t.date)) || '';
const ms = t => { const s = when(t); if (!s) return ''; return /T/.test(s) ? String(Date.parse(s)) : s; };

function instanceKey(calendar, event) {
  if (event.iCalUID) return event.iCalUID + '#' + (when(event.originalStartTime) || when(event.start));
  return calendar + '/' + event.id;
}

const tagCount = title => (String(title || '').match(/\[[^\]]*\]/g) || []).length;

/* ---------- the sync's own tags ----------
   A calendar-sync script adds tags to the copies it makes: "[DE] Title [<calendar name>]", "Title [tasks]",
   "Title [EXTERNAL]". Those come off the stored title (a leading [DE] shows "DE" to the team). Any other
   bracketed text is the team's own and stays, and so do "Canceled" / "CANCELLED" (the cancelled check reads them). */
const tagKey = t => String(t || '').toLowerCase().replace(/[\u2013\u2014]/g, '-').replace(/\s+/g, ' ').trim();
const SYNC_TAGS = new Set(['de', 'tasks', 'external']
  .concat(Object.keys(Cal.PEOPLE), Cal.SKIP.names).map(tagKey));
function cleanTitle(title) {
  const s = String(title == null ? '' : title);
  let hit = false;
  const out = s.replace(/\[([^\]]*)\]/g, (m, t) => { if (SYNC_TAGS.has(tagKey(t))) { hit = true; return ' '; } return m; });
  if (!hit) return s;
  const clean = out.replace(/\s+/g, ' ').trim();
  return clean || s.trim();
}
/* the item whose title has the fewest tags (the first, on a tie) */
const fewestTags = (items, titleOf) => items.reduce((best, x) => (best === null || tagCount(titleOf(x)) < tagCount(titleOf(best)) ? x : best), null);

/* ---------- places ----------
   A location is compared by its street words. Links (a meeting link, or the mail filter's rewrite of one) and
   words like "Zoom" say the event is online and carry no place; the rest is lower-cased with punctuation and a
   trailing "USA" gone. Two locations fit when either has no place words left (blank, or online only), or one's
   words are a run of the other's ("575 Madison" fits "575 Madison Ave, New York, NY 10022"). Two that each name
   a place and neither holds the other ("12 Test St 4A" and "12 Test St 5B", or another street) do not. */
const URL_RE = /\b(?:https?:\/\/|www\.)\S*/gi;
const VIDEO_RE = /\b(?:[\w-]+\.)?(?:meet\.google\.com|zoom\.us|zoomgov\.com|teams\.microsoft\.com|teams\.live\.com|webex\.com|gotomeeting\.com|whereby\.com|bluejeans\.com|chime\.aws)\S*/gi;
const ONLINE_WORD = /^(?:google meet|meet|zoom(?: meeting)?|microsoft teams(?: meeting)?|teams(?: meeting)?|webex(?: meeting)?|video call|video conference|virtual|online|remote|phone|phone call|call|conference call)$/;
const WAYS = { e: 'east', w: 'west', n: 'north', s: 'south' }, NO_PLACE_WORD = /^(?:unit|apt|apartment|residence)$/;
function locTokens(location) {
  const s = String(location == null ? '' : location).replace(URL_RE, ' ').replace(VIDEO_RE, ' ');
  const words = s.split(/[;\n\r]+/).map(p => p.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim())
    .filter(p => p && !ONLINE_WORD.test(p)).join(' ').split(' ').filter(Boolean);
  const n = words.length;
  if (words[n - 1] === 'usa') words.pop();
  else if (words[n - 2] === 'united' && words[n - 1] === 'states') words.length = n - 2;
  /* one street however it's typed: "225 E 79th", "225 East 79th St" and "225 E 79 - PHA". The word Street
     goes only after a number: "12 Ocean St" and "12 Ocean Ave" are two streets */
  words.forEach((w, i) => { if (w === 'street') words[i] = 'st'; });
  return words.filter((w, i) => !NO_PLACE_WORD.test(w) && !(w === 'st' && /^\d/.test(words[i - 1] || ''))).map(w => WAYS[w] || w.replace(/^(\d+)(?:st|nd|rd|th)$/, '$1'));
}
const runOf = (small, big) => {
  if (small.length > big.length) return false;
  for (let i = 0; i + small.length <= big.length; i++) { let k = 0; while (k < small.length && big[i + k] === small[k]) k++; if (k === small.length) return true; }
  return false;
};
const tokensFit = (a, b) => !a.length || !b.length || runOf(a, b) || runOf(b, a);
const locationsFit = (a, b) => tokensFit(locTokens(a), locTokens(b));

/* tags and leading initials ("KC - ", "GK: ", "JG - ") come off, for comparing only */
function stripTitle(title) {
  return String(title || '').replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^[A-Z]{2,3}\s*[-:–—]\s*/, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function rowStart(r) { return r.all_day ? String(r.starts_at).slice(0, 10) : String(Date.parse(r.starts_at)); }
const rowSig = r => { const t = stripTitle(r.title); return t ? t + '|' + rowStart(r) : ''; };

/* rule 3, over nodes { sig, toks }: the same signature and no two different places. A node joins a set of
   nodes only when its place fits every one of them, so a blank place cannot bridge two different streets. */
function joinBySig(nodes, find, union) {
  const seen = {};
  nodes.forEach((n, i) => {
    if (!n.sig) return;
    const bucket = seen[n.sig] = seen[n.sig] || [];
    const roots = [];
    bucket.forEach(j => { const r = find(j); if (roots.indexOf(r) === -1) roots.push(r); });
    roots.forEach(r => {
      if (find(i) === r) return;
      const mine = bucket.concat(i).filter(j => find(j) === find(i)), theirs = bucket.filter(j => find(j) === r);
      if (mine.every(a => theirs.every(b => tokensFit(nodes[a].toks, nodes[b].toks)))) union(i, theirs[0]);
    });
    bucket.push(i);
  });
}

function group(changed, knownIn) {
  const known = knownIn || {};
  const rows = known.rows || [], index = known.index || {};
  const nodes = [];

  const rowNodes = rows.map(r => {
    const n = { row: r, key: r.event_key, refs: (r.copies || []).map(c => c.calendar + '/' + c.eventId), ikey: r.event_key, toks: locTokens(r.location), sig: rowSig(r) };
    nodes.push(n); return n;
  });
  const copyNodes = changed.map(c => {
    const ref = c.calendar + '/' + c.event.id;
    const t = stripTitle(c.event.summary);
    const n = { copy: c, ref, ikey: instanceKey(c.calendar, c.event), refs: [ref], toks: locTokens(c.event.location),
      sig: t ? t + '|' + ms(c.event.start) : '' };
    nodes.push(n); return n;
  });

  const parent = nodes.map((_, i) => i);
  const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[Math.max(a, b)] = Math.min(a, b); };
  const by = (field) => {
    const seen = {};
    nodes.forEach((n, i) => {
      (field === 'refs' ? n.refs : [n[field]]).forEach(v => {
        if (!v || v === '||') return;
        if (seen[v] !== undefined) union(seen[v], i); else seen[v] = i;
      });
    });
  };
  by('ikey'); by('refs'); joinBySig(nodes, find, union);
  /* the copy index: a changed copy whose ref the seen file knows joins the stored row of that key */
  copyNodes.forEach(n => {
    const hit = index[n.ref];
    if (!hit) return;
    const rn = rowNodes.find(r => r.key === hit.key);
    if (rn) union(nodes.indexOf(rn), nodes.indexOf(n));
  });

  const comps = {};
  nodes.forEach((n, i) => { const r = find(i); (comps[r] = comps[r] || []).push(n); });

  const groups = Object.keys(comps).map(k => comps[k]).map(members => {
    const copies = members.filter(m => m.copy).map(m => m.copy);
    if (!copies.length) return null;
    const heldRows = members.filter(m => m.row).sort((a, b) => a.key < b.key ? -1 : 1);
    const seenKeys = members.filter(m => m.copy && index[m.ref]).map(m => index[m.ref].key).sort();
    const key = heldRows.length ? heldRows[0].key : seenKeys.length ? seenKeys[0] : instanceKey(copies[0].calendar, copies[0].event);
    const changedRefs = copies.map(c => c.calendar + '/' + c.event.id);
    const sibRefs = {};
    heldRows.forEach(h => h.refs.forEach(r => { if (changedRefs.indexOf(r) === -1) sibRefs[r] = 1; }));
    Object.keys(index).forEach(r => { if (index[r].key === key && changedRefs.indexOf(r) === -1) sibRefs[r] = 1; });
    const siblings = Object.keys(sibRefs).map(r => { const i = r.lastIndexOf('/'); return { calendar: r.slice(0, i), eventId: r.slice(i + 1) }; });
    const plain = fewestTags(copies, c => c.event.summary);
    let work = null;
    changedRefs.concat(Object.keys(sibRefs)).forEach(r => { if (!work && index[r] && index[r].key === key && index[r].work) work = index[r].work; });
    return { key, known: heldRows.length > 0 || seenKeys.length > 0, copies, siblings, title: cleanTitle(plain.event.summary || ''), work, sameStart: false, sameStartWith: [] };
  }).filter(Boolean);

  /* two groups at one start that might be one: neither location rules it out */
  const startOf = g => ms(g.copies[0].event.start);
  const locOf = g => g.copies.map(c => locTokens(c.event.location)).find(t => t.length) || [];
  groups.forEach((a, i) => groups.forEach((b, j) => {
    if (i >= j || startOf(a) !== startOf(b)) return;
    if (!tokensFit(locOf(a), locOf(b))) return;
    a.sameStart = b.sameStart = true; a.sameStartWith.push(b.key); b.sameStartWith.push(a.key);
  }));
  return groups;
}

/* ---------- the one-time cleanup of stored rows (job.js tidyStored) ----------
   Stored rows the rule above would have joined (the same signature and fitting places, or one copy in both)
   become one, and every row's title loses the sync's tags. Pure: it reads rows and says what to write.

     planTidy(rows, feedbackKeys) → { ops, conflicts }
       ops: [{ key, patch, absorbed: [event_key…], refs: ['<calendar>/<eventId>'…] }]   one per row that changes or survives a merge
            key is the survivor: the row with feedback, else the earliest event_key. patch holds only what changes.
            absorbed rows are deleted after the survivor is patched; refs are every copy the survivor now holds.
       conflicts: sets of rows where two or more have feedback; their rows are left apart (titles are still cleaned).
   feedbackKeys: a Set of event_keys that have showing_feedback. */
function planTidy(rowsIn, feedbackKeys) {
  const rows = (rowsIn || []).slice().sort((a, b) => a.event_key < b.event_key ? -1 : a.event_key > b.event_key ? 1 : 0);
  const fb = feedbackKeys || new Set();
  const nodes = rows.map(r => ({ row: r, refs: (r.copies || []).map(c => c.calendar + '/' + c.eventId), toks: locTokens(r.location), sig: rowSig(r) }));
  const parent = nodes.map((_, i) => i);
  const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[Math.max(a, b)] = Math.min(a, b); };
  const seenRef = {};
  nodes.forEach((n, i) => n.refs.forEach(r => { if (seenRef[r] !== undefined) union(seenRef[r], i); else seenRef[r] = i; }));
  joinBySig(nodes, find, union);

  const comps = {};
  nodes.forEach((n, i) => { const r = find(i); (comps[r] = comps[r] || []).push(n.row); });
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const ops = []; let conflicts = 0;

  Object.keys(comps).forEach(k => {
    let set = comps[k];
    const withFb = set.filter(r => fb.has(r.event_key));
    if (set.length > 1 && withFb.length > 1) {
      conflicts++;
      set.forEach(r => { const t = cleanTitle(r.title); if (t !== r.title) ops.push({ key: r.event_key, patch: { title: t }, absorbed: [], refs: (r.copies || []).map(c => c.calendar + '/' + c.eventId) }); });
      return;
    }
    const surv = withFb[0] || set[0];
    const others = set.filter(r => r !== surv);
    const patch = {};
    if (others.length) {
      const copies = [], seenC = {};
      set.slice().sort((a, b) => (a === surv ? -1 : b === surv ? 1 : 0)).forEach(r => (r.copies || []).forEach(c => { const id = c.calendar + '/' + c.eventId; if (!seenC[id]) { seenC[id] = 1; copies.push({ calendar: c.calendar, eventId: c.eventId }); } }));
      if (!same(copies, surv.copies)) patch.copies = copies;
      const agents = []; set.forEach(r => (r.agent_ids || []).forEach(a => { if (agents.indexOf(a) === -1) agents.push(a); }));
      if (!same(agents, surv.agent_ids || [])) patch.agent_ids = agents;
      const notes = [], seenN = {};
      set.slice().sort((a, b) => (a === surv ? -1 : b === surv ? 1 : 0)).forEach(r => (r.notes_feedback || []).forEach(n => { const id = JSON.stringify(n); if (!seenN[id]) { seenN[id] = 1; notes.push(n); } }));
      if (!same(notes, surv.notes_feedback || [])) patch.notes_feedback = notes;
      if (!surv.cancelled && set.some(r => r.cancelled)) patch.cancelled = true;
      const latest = set.map(r => r.changed_at).filter(Boolean).sort((a, b) => Date.parse(a) - Date.parse(b)).pop();
      if (latest && Date.parse(latest) > Date.parse(surv.changed_at || 0)) patch.changed_at = latest;
      if (!locTokens(surv.location).length) { const o = set.find(r => locTokens(r.location).length) || (surv.location ? null : set.find(r => r.location)); if (o) patch.location = o.location; }
      if (!surv.market) { const o = set.find(r => r.market); if (o) patch.market = o.market; }
      /* the link: a person's first, then the survivor's own, then any other row's */
      const has = r => r.place_id || r.property_id;
      const linked = surv.match_source === 'person' ? null : others.find(r => r.match_source === 'person' && has(r)) || (has(surv) ? null : others.find(has));
      if (linked) ['place_id', 'property_id', 'match_source', 'matched_by'].forEach(f => { const v = linked[f] == null ? null : linked[f]; if (v !== (surv[f] == null ? null : surv[f])) patch[f] = v; });
    }
    const best = fewestTags(set.slice().sort((a, b) => (a === surv ? -1 : b === surv ? 1 : 0)), r => r.title);
    const title = cleanTitle(best.title);
    if (title !== surv.title) patch.title = title;
    if (!others.length && !Object.keys(patch).length) return;
    const refs = (patch.copies || surv.copies || []).map(c => c.calendar + '/' + c.eventId);
    ops.push({ key: surv.event_key, patch, absorbed: others.map(r => r.event_key), refs });
  });
  return { ops, conflicts };
}

module.exports = { group, instanceKey, stripTitle, locTokens, locationsFit, cleanTitle, fewestTags, planTidy };
