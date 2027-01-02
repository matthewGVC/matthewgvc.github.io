/* ============================================================
   TALK FIX: who has a listing's Asana task (or one step of its checklist), and a comment on it, from the listing's page.

   One set of rules, read by the page (job-page/talk-ask.js) and the desktop app's writer (helper/talk-write.js); ask_assign() and
   ask_comment() (the comments migration) hold an SQL copy of who, which listings, who can be picked and what a comment may be.
   A person presses, every time: the workspace never writes a comment or assigns anybody by itself, and the history of changes stays here
   (Matt, 2026-12-31: "comments can be annoying if every small change gets a comment").

   Rows of asana_writes, each with `asked_uid`, the sign-in that asked:
     field 'assign'   value { from, to }      Asana account ids, null for nobody; task_gid is the listing's task, or a step's
     field 'comment'  value { text, print }   the text only while it waits (a trigger empties it), then { print }

     fits(row)                → a listing these may be asked on
     whoHas(row, step, rows, now) → { known, gid, name }: who has it, with a change saved here in the last ten minutes laid over it. step: one of the checklist's, or null
     stepFits(row, step)      → may this step be given to somebody here
     people(users)            → the accounts to pick from [{ gid, name, label }], by name
     hasIt(who)               → the line, or '' when it isn't known
     assignSays(o), commentSays(o) → the forms' sentences [{ id, text }], each only when true
     agentSays(o)             → what changes about the listing's suggested agent, or ''
     clean(text), read(text)  → the text as it is sent; { text } or { no: the sentence }
     sent(name, owner, text)  → what Asana gets
     assignLines(rows, row, people, now), commentLines(rows, now) → the status lines [{ kind, text, row }], one for each task and each comment; AWAY the app is quiet
     SAY what a failed row stores; SAID the database's refusals; SINCE for a form still open; TWICE for a comment that may be there already; said(e)
   ============================================================ */
(function (global, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function (k) {
    return node ? { FX: require('./asana-fix.js'), MAP: require('./asana-map.js') }[k] : { FX: global.GVC_ASANA_FIX, MAP: global.GVC_ASANA }[k];
  });
  if (node) module.exports = api; else global.GVC_TALK_FIX = api;
})(typeof window !== 'undefined' ? window : globalThis, function (lib) {
  'use strict';
  var ASSIGN = 'assign', COMMENT = 'comment', KIND = { assign: 'assign-write', comment: 'comment-write' }, SWITCH = { assign: 'assign', comment: 'comments' };
  var MIN = 60000, WAIT_MS = 10 * MIN, DAY_MS = 24 * 60 * MIN, SEEN_MS = 3 * DAY_MS, MOST = 1000;
  var EDGE = ' \\t\\n\\u00a0\\u200b\\ufeff', START = new RegExp('^[' + EDGE + ']+'), END = new RegExp('[' + EDGE + ']+$');   // the migration trims the same six

  function own(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function id(v) { return v === null || v === undefined || v === '' ? null : String(v); }
  function age(iso, now) { var t = Date.parse(iso); return isNaN(t) ? Infinity : now - t; }

  /* ---------- which listings, which steps ---------- */
  /* a live task of its own, our own purchases too; the database has the same test (ask_assign, ask_comment) */
  function fits(row) {
    var a = row && row.asana;
    return !!(row && row.id && row.market && row.stage && row.stage !== 'Archived' && row.asana_gid && a && String(a.gid || '') === String(row.asana_gid) && !a.gone && !a.completed &&
      !/\[\s*duplicate\s*\]/i.test(String(a.name || '')) && !/TJ New Dev/i.test(String(a.section || (row.dev_project_id && row.stage === 'Prep' ? 'TJ New Dev' : ''))));
  }
  function steps(row) { return (((row && row.asana) || {}).checklist || []).reduce(function (all, b) { return all.concat(b.steps || []); }, []); }
  function stepFits(row, step) { return fits(row) && !!step && !!step.gid && !step.done && !step.fixed && own(step, 'whoGid'); }

  /* ---------- who has it ---------- */
  function mine(rows, gid) {
    return (rows || []).filter(function (w) { return w && w.field === ASSIGN && String(w.task_gid) === String(gid) && w.value && own(w.value, 'from') && own(w.value, 'to'); })
      .sort(function (a, b) { return Date.parse(b.asked_at) - Date.parse(a.asked_at); });
  }
  function whoHas(row, step, rows, now, list) {
    var a = (row && row.asana) || {}, at = step || a, key = step ? 'whoGid' : 'assigneeGid';
    if (!own(at, key)) return { known: false, gid: null, name: null };   // not read from Asana since this began
    var out = { known: true, gid: id(at[key]), name: (step ? at.who : at.assignee) || null };
    // one refused because somebody else had it says who (the app's `seen`): that is who has it until the next read
    var landed = function (x) { return x.status === 'done' || (x.status === 'failed' && !!x.seen && typeof x.seen === 'object' && own(x.seen, 'v')); };
    var then = function (x) { return id(x.status === 'done' ? x.value.to : x.seen.v); };
    // every change that landed in the last ten minutes, oldest first, each only when it starts from who has it by then: one read back already, or changed by somebody since, adds nothing
    var w = mine(rows, step ? step.gid : row.asana_gid).filter(function (x) { return landed(x) && age(x.done_at || x.asked_at, now) < WAIT_MS; }).reverse()
      .reduce(function (last, x) { return id(x.value.from) === (last ? then(last) : out.gid) ? x : last; }, null);
    if (!w || then(w) === out.gid) return out;
    var p = then(w) === null ? null : pick(list, then(w));
    return { known: true, gid: then(w), name: p ? p.label : null };
  }

  /* only accounts the app has seen lately, by the newest it has seen: a PC that was off for a week empties nothing */
  function people(users) {
    var all = (users || []).filter(function (u) { return u && u.gid && u.name; }), newest = Math.max.apply(null, all.map(function (u) { return Date.parse(u.seen_at) || 0; }).concat(0));
    return all.filter(function (u) { return newest - (Date.parse(u.seen_at) || 0) < SEEN_MS; })
      .map(function (u) { return { gid: String(u.gid), name: u.name, label: u.name + (u.short ? ' (' + u.short + ')' : '') }; })
      .sort(function (a, b) { return a.label.localeCompare(b.label); });
  }
  function pick(list, gid) { return (list || []).filter(function (p) { return String(p.gid) === String(gid); })[0] || null; }
  function hasIt(who) { return !who || !who.known ? '' : who.gid === null ? 'Nobody has this in Asana.' : (who.name || 'Somebody') + ' has this in Asana.'; }

  /* ---------- the forms' sentences ---------- */
  /* the listing's agents are confirmed here, or Asana's Point Person names them, or an earlier task's are kept: then who has the task changes nothing.
     o: { row, from, to (names, or null), initials, roster } */
  function agentSays(o) {
    var row = o.row, a = row.asana || {}, core = row.core || {}, kept = (a.kept || {}).agents, M = lib('MAP');
    if ((core.agentIds || []).length || !M) return '';
    var ids = function (name) { return kept && kept.length ? kept : M.agentsOf({ fields: a.fields || {}, assignee: name }, o.initials, o.roster).ids; };
    var was = ids(o.from), then = ids(o.to), names = function (l) { return l.map(function (i) { return (o.roster || []).filter(function (p) { return p.id === i; }).map(function (p) { return p.name; })[0] || i; }).join(' and '); };
    if (was.join() === then.join()) return '';
    return then.length ? 'No agent is confirmed here, so the workspace will suggest ' + names(then) + ' as its agent.' : 'The workspace will no longer suggest ' + names(was) + ' as its agent.';
  }
  /* o: { row, step, who (whoHas), to: a person of the list, null for nobody, undefined while nothing is picked, owner, initials, roster } */
  function assignSays(o) {
    var out = [], say = function (k, text) { if (text) out.push({ id: k, text: text }); };
    if (o.to === undefined || id(o.to && o.to.gid) === o.who.gid) return out;
    if (o.to) say('tell', o.to.name + ' may be told by Asana, and will follow this ' + (o.step ? 'step' : 'listing') + ' there.');
    if (o.who.gid !== null) say('off', 'Asana takes ' + (o.who.name || 'the person who has it now') + ' off it. Anyone following it still does.');
    if (!o.owner) say('matt', 'Asana shows this as Matt\'s doing.');
    if (!o.step) say('agent', agentSays({ row: o.row, from: o.who.name, to: o.to ? o.to.name : null, initials: o.initials, roster: o.roster }));
    return out;
  }
  /* o: { owner, text } */
  function commentSays(o) {
    var out = [];
    if (!o.owner) out.push({ id: 'matt', text: 'Asana shows this as Matt\'s comment, with your name at the start.' });
    out.push({ id: 'tell', text: 'Anyone who follows this listing there may get an email. A comment can\'t be taken back from here.' });
    if (/@/.test(String(o.text || ''))) out.push({ id: 'tag', text: 'This doesn\'t tag anyone in Asana.' });
    return out;
  }

  /* ---------- a comment's text ---------- */
  function clean(text) { return String(text == null ? '' : text).replace(/\r\n?/g, '\n').replace(START, '').replace(END, ''); }
  function size(s) { return Array.from(s).length; }   // letters as the database counts them, an emoji one
  /* a link to a person may tag them: in Asana, only a task or a project, each with a number for its id */
  function badLink(s) {
    var re = /app\.asana\.com([^ \t\n<>"')\]]*)/gi, m;
    while ((m = re.exec(s))) if (!/^\/(0\/\d+\/\d+(\/f)?|1\/\d+\/(project\/\d+(\/task\/\d+)?|task\/\d+))\/?([?#].*)?[.,;:!?]*$/.test(m[1])) return true;
    return false;
  }
  function read(text) {
    var s = clean(text), n = size(s);
    if (!s) return { no: 'Write the comment first.' };
    if (n > MOST) return { no: 'Keep it to 1,000 characters. This is ' + n.toLocaleString('en-US') + '.' };
    if (badLink(s)) return { no: 'From Asana, only a link to a task or a project can go in. A link to a person may tag them.' };
    return { text: s };
  }
  function sent(name, owner, text) { return owner ? text : name + ' (from the workspace): ' + text; }

  /* ---------- while and after it is sent ---------- */
  var SAY = Object.assign({}, lib('FX').SAY, {
    newer: 'somebody else has it in Asana now',
    step: 'that step has moved or is done. Look at it in Asana',
    someone: 'that person can\'t be given this from here. Do it in Asana',
    complete: 'the Asana task is marked complete. Use Asana',
    dark: 'this is switched off right now. Do it in Asana',
    cap: 'that is all of these for today. Do it in Asana',
    fit: 'this can\'t be done from here for this listing any more. Do it in Asana'
  });
  var SAID = Object.assign({}, lib('FX').SAID, {
    'not your market': 'You can do this on listings in your own market.',
    'changed': 'Somebody else has this in Asana now. Reload the page and look again.',
    'not this step': 'That step can\'t be given to somebody here. Do it in Asana.',
    'not this person': 'That person can\'t be picked here. Do it in Asana.',
    'just sent': 'You sent that a moment ago.',
    'bad comment': 'That can\'t be sent from here. Write it in Asana.',
    'too many': 'That is a lot in an hour. Try again later, or use Asana.',
    'bad value': 'Nothing has changed.'
  });
  var SINCE = 'Who has this changed while you were here. Look again before you save.';   // the form is still open, and shows it already
  var TWICE = 'Asana may already have this comment. Check there before you send it again.';   // its words are back in the box after an answer nobody can read
  var AWAY = 'Matt\'s computer hasn\'t checked in, so this can\'t be done from here right now. Reload this page in a few minutes, or do it in Asana.';
  function said(e) { return lib('FX').said(e, SAID); }
  function isOpen(w) { return w.status === 'waiting' || w.status === 'working'; }
  /* `it` opens the sentences ("This", "Your comment"); `again` is what to do */
  function tryLine(w, now, o) {
    var old = age(w.asked_at, now) >= DAY_MS, e = String(w.error || '').trim().replace(/[.\s]+$/, ''), say = function (kind, text) { return old ? null : { kind: kind, text: text, row: w }; };
    if (isOpen(w) && age(w.asked_at, now) < WAIT_MS) return say('waiting', o.going);
    if (w.status === 'waiting' || e === SAY.old) return say('old', o.it + ' was not sent. Matt\'s computer may have been off. ' + o.again);
    if (w.status === 'working' || e === SAY.maybe || e === SAY.unsure) return say('unsure', o.unsure);
    if (w.status !== 'failed' || e === 'Replaced') return null;
    return say('failed', o.it + ' was not sent: ' + (e || SAY.wrong) + '.');
  }
  function newest(rows) { return rows.slice().sort(function (a, b) { return Date.parse(b.asked_at) - Date.parse(a.asked_at); }); }
  function firstOfEach(rows, key) { var seen = {}; return rows.filter(function (w) { var k = key(w); if (own(seen, k)) return false; return seen[k] = true; }); }
  /* the newest change of the listing's task and of each of its steps, so one that failed is never hidden by another that landed.
     Once our copy says the same as a change that landed, Asana has been read back and there is nothing to say */
  function assignLines(rows, row, list, now) {
    var all = steps(row), stepOf = function (w) { return all.filter(function (x) { return x.gid && String(x.gid) === String(w.task_gid); })[0]; };
    // a step that has gone since still has its refusal said, by the name it had; an earlier task of this listing has nothing said
    var ours = (rows || []).filter(function (x) { return x && x.field === ASSIGN && x.value && own(x.value, 'from') && own(x.value, 'to') && (String(x.task_gid) === String(row.asana_gid) || stepOf(x) || (x.status !== 'done' && !!x.asana_field && x.asana_field !== 'Assignee')); });
    return firstOfEach(newest(ours), function (w) { return String(w.task_gid); }).map(function (w) {
      var step = String(w.task_gid) === String(row.asana_gid) ? null : stepOf(w) || { name: w.asana_field }, copy = id((step || row.asana)[step ? 'whoGid' : 'assigneeGid']), it = step ? '\u201c' + step.name + '\u201d' : 'this';
      var aim = id(w.value.to), p = aim === null ? null : pick(list, aim), to = aim === null ? '' : p ? p.name : 'somebody';
      if (w.status === 'done') return copy !== aim && whoHas(row, step, rows, now, list).gid === aim ? { kind: 'done', text: (to ? to.charAt(0).toUpperCase() + to.slice(1) : 'Nobody') + ' has ' + it + ' in Asana now.', row: w } : null;
      if (w.status === 'failed' && copy === aim) return null;   // Asana says it already
      return tryLine(w, now, { it: step ? 'The change to ' + it : 'The change', again: 'Try it again.', going: to ? 'Giving ' + it + ' to ' + to + ' in Asana. This takes about a minute.' : 'Taking everybody off ' + it + ' in Asana. This takes about a minute.',
        unsure: 'Asana may or may not have changed who has ' + it + '. Check there before you try again.' });
    }).filter(Boolean);
  }
  /* each comment's own newest try (by its print: the same words sent again take the first try's place). Only the newest comment is said to have landed */
  function commentLines(rows, now) {
    return firstOfEach(newest((rows || []).filter(function (x) { return x && x.field === COMMENT; })), function (w) { return (w.value && w.value.print) || w.id; }).map(function (w, i) {
      if (w.status === 'done') return !i && age(w.done_at || w.asked_at, now) < DAY_MS ? { kind: 'done', text: 'Your comment is in Asana.', row: w } : null;
      var it = i ? 'An earlier comment' : 'Your comment';
      return tryLine(w, now, { it: it, again: 'Send it again.', going: i ? 'Sending an earlier comment to Asana too.' : 'Sending your comment to Asana. This takes about a minute.', unsure: 'Asana may or may not have ' + (i ? 'an earlier comment' : 'your comment') + '. Check there before you write it again.' });
    }).filter(Boolean);
  }

  return { ASSIGN: ASSIGN, COMMENT: COMMENT, KINDS: [ASSIGN, COMMENT], KIND: KIND, SWITCH: SWITCH, WAIT_MS: WAIT_MS, DAY_MS: DAY_MS, MOST: MOST, SAY: SAY, SAID: SAID, SINCE: SINCE, TWICE: TWICE,
    fits: fits, steps: steps, stepFits: stepFits, whoHas: whoHas, people: people, pick: pick, hasIt: hasIt, agentSays: agentSays, assignSays: assignSays, commentSays: commentSays,
    clean: clean, size: size, read: read, sent: sent, assignLines: assignLines, commentLines: commentLines, AWAY: AWAY, said: said,
    isOn: function (sw, m, now) { return lib('FX').isOn(sw, m, now); }, isAway: function (sw, m, now) { return lib('FX').isAway(sw, m, now); } };
});
