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
     3. the same start, the same end and the same title once [tags] and leading
        initials are taken off (for comparing only), and the same place: two
        locations that differ (trimmed, any case) keep two showings apart, a blank
        one does not. A title that is empty once stripped never groups by this rule.

   Two different showings at the same start stay two groups. Where that leaves
   two groups at one start that might be one (neither location says otherwise),
   each is marked sameStart: true (the name classify.js's verdict() asks sameEvent by) and
   lists the other groups' keys in sameStartWith, so Claude is asked just those.

     instanceKey(calendar, event)
     stripTitle(title)
     group(changed, known) → [{ key, known, copies, siblings, title, work, sameStart, sameStartWith }]

   changed: [{ calendar, event }] (event as Google gave it)
   known:   { rows: [calendar_events rows (event_key, copies, title, starts_at, ends_at, all_day)],
              index: calendar-seen.json's copy index { "<calendar>/<event id>": { key, work } } }  (classify.js createSeen().copyIndex())
   key      the group's event_key: a stored row's key stays with the group even when the
            copy that supplied it is gone; a new group takes its first copy's instance key.
   copies   the changed copies; siblings: the known copies that did not change ({ calendar, eventId }).
   title    the plain copy's title (no [tags]), else the first copy's.
   work     the cached verdict of the group ('yes' | 'no' | 'unsure'), if the index holds one, else null.
   ============================================================ */
'use strict';

const when = t => (t && (t.dateTime || t.date)) || '';
const ms = t => { const s = when(t); if (!s) return ''; return /T/.test(s) ? String(Date.parse(s)) : s; };

function instanceKey(calendar, event) {
  if (event.iCalUID) return event.iCalUID + '#' + (when(event.originalStartTime) || when(event.start));
  return calendar + '/' + event.id;
}

const hasTag = title => /\[[^\]]*\]/.test(title || '');

/* tags and leading initials ("KC - ", "GK: ", "JG - ") come off, for comparing only */
function stripTitle(title) {
  return String(title || '').replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^[A-Z]{2,3}\s*[-:–—]\s*/, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

const normLoc = l => String(l || '').trim().toLowerCase();

function rowStart(r) { return r.all_day ? String(r.starts_at).slice(0, 10) : String(Date.parse(r.starts_at)); }

function group(changed, knownIn) {
  const known = knownIn || {};
  const rows = known.rows || [], index = known.index || {};
  const nodes = [];

  const rowNodes = rows.map(r => {
    const t = stripTitle(r.title);
    const n = { row: r, key: r.event_key, refs: (r.copies || []).map(c => c.calendar + '/' + c.eventId), ikey: r.event_key, loc: normLoc(r.location),
      sig: t ? t + '|' + rowStart(r) + '|' + (r.ends_at ? (r.all_day ? String(r.ends_at).slice(0, 10) : String(Date.parse(r.ends_at))) : '') : '' };
    nodes.push(n); return n;
  });
  const copyNodes = changed.map(c => {
    const ref = c.calendar + '/' + c.event.id;
    const t = stripTitle(c.event.summary);
    const n = { copy: c, ref, ikey: instanceKey(c.calendar, c.event), refs: [ref], loc: normLoc(c.event.location),
      sig: t ? t + '|' + ms(c.event.start) + '|' + ms(c.event.end) : '' };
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
  /* rule 3: same signature, and no two different places (a blank place fits any) */
  const bySig = () => {
    const seen = {};
    nodes.forEach((n, i) => {
      if (!n.sig) return;
      (seen[n.sig] = seen[n.sig] || []).forEach(j => { if (!n.loc || !nodes[j].loc || n.loc === nodes[j].loc) union(j, i); });
      seen[n.sig].push(i);
    });
  };
  by('ikey'); by('refs'); bySig();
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
    const plain = copies.find(c => !hasTag(c.event.summary)) || copies[0];
    let work = null;
    changedRefs.concat(Object.keys(sibRefs)).forEach(r => { if (!work && index[r] && index[r].key === key && index[r].work) work = index[r].work; });
    return { key, known: heldRows.length > 0 || seenKeys.length > 0, copies, siblings, title: String(plain.event.summary || ''), work, sameStart: false, sameStartWith: [] };
  }).filter(Boolean);

  /* two groups at one start that might be one: neither location rules it out */
  const startOf = g => ms(g.copies[0].event.start);
  const locOf = g => normLoc((g.copies.find(c => c.event.location) || { event: {} }).event.location);
  groups.forEach((a, i) => groups.forEach((b, j) => {
    if (i >= j || startOf(a) !== startOf(b)) return;
    const la = locOf(a), lb = locOf(b);
    if (la && lb && la !== lb) return;
    a.sameStart = b.sameStart = true; a.sameStartWith.push(b.key); b.sameStartWith.push(a.key);
  }));
  return groups;
}

module.exports = { group, instanceKey, stripTitle };
