/* ============================================================
   CALENDAR EVAL (stage 10, Task 10): which model is accurate enough to decide what is work?

     node scripts/calendar-eval.js <labels.jsonl> --model <id> [--sample <sample.jsonl>] [--limit n] [--subscription]

   --subscription asks through this PC's Claude Code sign-in (helper/claude-via.js), never the paid key. It stays inside the
   150 questions a day the subscription is allowed, counted with the desktop app's own (usage.json, read before each
   question, never written), so the whole set takes several nights: the answers are kept in
   exports\calendar-eval-<model>-answers.json and each run carries on, the likeliest to go wrong first. It is scored
   when every label has an answer.

   <labels.jsonl> is exports\calendar-labels-<date-time>.jsonl, one line per labelled group:
     { key, work: yes|no|unsure, kind, cancelled, place: <places.id or null>, sample: <file name> }
   Both it and the sample (exports\calendar-sample-*.jsonl, written by the dry read) stay out of
   git: they hold real titles. The groups are rebuilt from the sample with helper/calendar/copies.js
   exactly as the job does, so a label's key is the group's key.

   It runs classify.js verdict() (with makeAsk(cfg, { model })) on each labelled group, with the
   candidate places match.js narrows to (the places are read, read-only, from Supabase), and prints
   the bar's four figures and the wrong ones by key. Nothing is written anywhere. A title is
   printed only for a wrong one (it is the point of the list).

   The bar (the plan's "My calls"):
     personal events judged work   0
     work recall                   >= 95%   (a work event judged yes; unsure counts as a miss)
     place accuracy                >= 95%   (the labelled place picked; "none" is a place too)
     cancelled                     100%     (every cancelled event judged cancelled)
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const { group } = require('../helper/calendar/copies.js');
const M = require('../helper/calendar/match.js');
const C = require('../helper/calendar/classify.js');
const Cal = require('../helper/calendar/calendars.js');
/* the agents an event's own calendars name: what job.js passes to candidates() before Claude has answered */
const agentsOf = g => Array.from(new Set(g.copies.concat(g.siblings || []).map(c => (Cal.known(c.calendar) ? Cal.PEOPLE[c.calendar] : null)).filter(p => p && p.rosterId).map(p => p.rosterId)));

const EXPORTS = path.join(__dirname, '..', 'exports');

/* the sample's lines become events with an id (their line number), then groups, the way the job does */
function groupsFromSample(file) {
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  const changed = lines.map((l, i) => {
    const r = JSON.parse(l);
    const t = s => (/T/.test(s) ? { dateTime: s } : { date: s });
    return { calendar: r.calendar, event: { id: 'L' + (i + 1), summary: r.title, start: t(r.start), end: t(r.end), location: r.location } };
  });
  return group(changed, {});
}

function readLabels(file) {
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
}

async function mapLimit(xs, n, fn) {
  const out = new Array(xs.length); let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < xs.length) { const i = next++; out[i] = await fn(xs[i], i); }
  }));
  return out;
}

const pct = (a, b) => b ? (100 * a / b).toFixed(1) + '%' + ' (' + a + '/' + b + ')' : 'n/a (0)';

/* personal events first (none may be judged work), then buyer showings, then cancelled ones; a label of "unsure" is barely scored, so last */
const risk = l => (l.work === 'no' ? 0 : l.work === 'unsure' ? 4 : l.kind === 'buyer_showing' ? 1 : l.cancelled ? 2 : 3);

const DAY_LIMIT = 150, SPARE = 10;   // the subscription's allowance for a day (claude-via.js CLI_A_DAY), less a few left for the app
/* o: { labels, byKey, places, model, home, file, ask?, now? } → { <key>: verdict } of all that are answered so far */
async function overNights(o) {
  const now = o.now || Date.now, p = n => String(n).padStart(2, '0');
  const today = () => { const d = new Date(now()); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
  let s = { model: o.model, answers: {} };
  if (fs.existsSync(o.file)) s = JSON.parse(fs.readFileSync(o.file, 'utf8'));   // a damaged file stops the run: its answers aren't thrown away
  const write = (f, d) => { fs.writeFileSync(f + '.tmp', JSON.stringify(d)); fs.renameSync(f + '.tmp', f); };
  const save = () => write(o.file, s);
  const countFile = path.join(path.dirname(o.file), 'calendar-eval-asked.json');   // one count for the day, whichever model is tested
  const appAsked = () => {
    const f = path.join(o.home, 'usage.json');
    if (!fs.existsSync(f)) return 0;
    const u = JSON.parse(fs.readFileSync(f, 'utf8'));
    return u.day === today() ? Number(u.claude) || 0 : 0;
  };
  const cli = o.ask || require('../helper/claude-via.js').cliAsk({ model: o.model });
  const ask = async (prompt, schema) => {
    let n = fs.existsSync(countFile) ? JSON.parse(fs.readFileSync(countFile, 'utf8')) : {};
    if (n.day !== today()) n = { day: today(), asked: 0 };
    if (n.asked + appAsked() >= DAY_LIMIT - SPARE) throw Object.assign(new Error('today\'s questions are used'), { stop: true });
    n.asked++; write(countFile, n);   // counted before it is asked, so a crash never asks for free
    return cli(prompt, schema);
  };
  let failedInARow = 0;
  for (const l of o.labels.filter(x => !s.answers[x.key]).sort((a, b) => risk(a) - risk(b))) {
    const g = o.byKey[l.key];
    try {
      s.answers[l.key] = await C.verdict({ ask, group: g, candidates: M.candidates(g, o.places, { agentIds: agentsOf(g) }) });
      failedInARow = 0; save();
    } catch (e) {
      if (e.stop) break;
      if (e.status >= 400 && e.status < 500) { console.log('Stopped: ' + e.message); break; }   // not signed in, or the subscription's own limit
      if (++failedInARow >= 3) { console.log('Stopped after three failures in a row: ' + e.message); break; }
    }
  }
  return s.answers;
}

async function main() {
  const args = process.argv.slice(2);
  const opt = n => { const i = args.indexOf('--' + n); return i === -1 ? null : args[i + 1]; };
  const labelsFile = args.find(a => !a.startsWith('--') && a !== opt('model') && a !== opt('sample') && a !== opt('limit'));
  const model = opt('model');
  if (!labelsFile || !model) { console.log('Usage: node scripts/calendar-eval.js <labels.jsonl> --model <id> [--sample <sample.jsonl>] [--limit n]'); process.exit(1); }
  let labels = readLabels(labelsFile);
  if (opt('limit')) labels = labels.slice(0, Number(opt('limit')));
  const sampleFile = opt('sample') || path.join(EXPORTS, labels[0].sample);

  const cfg = require('../helper/config.js').loadConfig();
  const sub = args.includes('--subscription');
  const ask = sub ? null : C.makeAsk(cfg, { model });
  if (!ask && !sub) { console.log('No Anthropic key in the helper config.'); process.exit(1); }
  const { createClient } = require('../helper/supabase.js');
  const places = await createClient(cfg).select('places', {}, 'id,address,town,label,market,key');   // read only

  const groups = groupsFromSample(sampleFile), byKey = {};
  groups.forEach(g => { byKey[g.key] = g; });
  const missing = labels.filter(l => !byKey[l.key]);
  if (missing.length) { console.log(missing.length + ' labelled keys are not in the sample (first: ' + missing[0].key + '). Wrong sample?'); process.exit(1); }

  let kept = null;
  if (sub) {
    kept = await overNights({ labels, byKey, places, model, home: cfg.home, file: path.join(EXPORTS, 'calendar-eval-' + model.replace(/[^\w.-]/g, '') + '-answers.json') });
    const left = labels.filter(l => !kept[l.key]).length;
    if (left) { console.log(labels.length - left + ' of ' + labels.length + ' answered, ' + left + ' to go. Run it again another day.'); return; }
  }

  const ask1 = async (g, cands) => {
    for (let t = 0; ; t++) {
      try { return await C.verdict({ ask, group: g, candidates: cands }); }
      catch (e) { if (t >= 2) return { error: e.message }; await new Promise(r => setTimeout(r, 1500 * (t + 1))); }
    }
  };
  const t0 = Date.now();
  const results = await mapLimit(labels, 5, async l => {
    const g = byKey[l.key], cands = M.candidates(g, places, { agentIds: agentsOf(g) });   // the same hint the job gives (job.js agentsOf, before a verdict)
    const v = kept ? kept[l.key] : await ask1(g, cands);
    return { l, g, cands, v };
  });

  const errors = results.filter(r => r.v.error);
  const done = results.filter(r => !r.v.error);
  const wrong = [];
  const note = (r, why) => wrong.push({ key: r.l.key, why, title: r.g.title, label: r.l, v: r.v, cands: r.cands });

  const personal = done.filter(r => r.l.work === 'no');
  const personalWork = personal.filter(r => r.v.work === 'yes');
  personalWork.forEach(r => note(r, 'personal judged work'));

  const work = done.filter(r => r.l.work === 'yes');
  const recalled = work.filter(r => r.v.work === 'yes');
  work.filter(r => r.v.work !== 'yes').forEach(r => note(r, 'work judged ' + r.v.work));

  const placeSet = work;   // a place is only labelled on work
  const pickedId = r => (r.v.place >= 0 && r.cands[r.v.place]) ? r.cands[r.v.place].id : null;
  const placeOk = placeSet.filter(r => pickedId(r) === (r.l.place || null));
  const unreachable = placeSet.filter(r => r.l.place && !r.cands.some(c => c.id === r.l.place));
  placeSet.filter(r => pickedId(r) !== (r.l.place || null)).forEach(r => note(r, 'place: picked ' + (pickedId(r) || 'none') + ', labelled ' + (r.l.place || 'none') + (r.l.place && !r.cands.some(c => c.id === r.l.place) ? ' (not among the candidates)' : '')));

  const cancelled = done.filter(r => r.l.cancelled === true);
  const cancelledOk = cancelled.filter(r => r.v.cancelled === true);
  cancelled.filter(r => r.v.cancelled !== true).forEach(r => note(r, 'cancelled missed'));
  const falseCancel = done.filter(r => r.l.cancelled !== true && r.v.cancelled === true);
  falseCancel.forEach(r => note(r, 'judged cancelled, not labelled so'));

  const kindSet = work.filter(r => r.l.kind), kindOk = kindSet.filter(r => r.v.kind === r.l.kind);
  const unsureAll = done.filter(r => r.v.work === 'unsure').length;

  const pass = personalWork.length === 0 && work.length && recalled.length / work.length >= 0.95 &&
    placeSet.length && placeOk.length / placeSet.length >= 0.95 && cancelledOk.length === cancelled.length;

  console.log('Model: ' + model + '   labelled groups: ' + labels.length + ' (work ' + labels.filter(l => l.work === 'yes').length + ', personal ' + personal.length + ', unsure ' + labels.filter(l => l.work === 'unsure').length + ')   ' + Math.round((Date.now() - t0) / 1000) + ' s');
  if (errors.length) console.log('Calls that failed (not scored): ' + errors.length + ' — ' + errors[0].v.error);
  console.log('');
  console.log('1. personal events judged work (must be 0):  ' + personalWork.length + ' of ' + personal.length);
  console.log('2. work recall (at least 95%):               ' + pct(recalled.length, work.length));
  console.log('3. place accuracy (at least 95%):            ' + pct(placeOk.length, placeSet.length) + '   [labelled place not among candidates: ' + unreachable.length + ']');
  console.log('4. cancelled (100%):                         ' + pct(cancelledOk.length, cancelled.length) + '   [judged cancelled but not labelled: ' + falseCancel.length + ']');
  console.log('   also: kind right ' + pct(kindOk.length, kindSet.length) + '; judged unsure ' + unsureAll + ' (of the work-labelled: ' + work.filter(r => r.v.work === 'unsure').length + ' of ' + work.length + '); wrong in all ' + wrong.length);
  console.log('   ' + (pass ? 'PASSES the bar' : 'DOES NOT pass the bar'));
  if (wrong.length) {
    console.log('\nThe wrong ones:');
    wrong.forEach(w => console.log('  ' + w.key + '  ' + w.why + '\n      title: ' + String(w.title).slice(0, 100) + '\n      said: work=' + w.v.work + ' kind=' + w.v.kind + ' cancelled=' + w.v.cancelled + ' place=' + w.v.place + '   label: work=' + w.label.work + ' kind=' + w.label.kind));
  }
}

if (require.main === module) main().catch(e => { console.log('Failed: ' + e.message); process.exit(1); });

module.exports = { groupsFromSample, readLabels, overNights };
