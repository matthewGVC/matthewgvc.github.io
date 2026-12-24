/* ============================================================
   WEEKLY REPORT — the Sunday email (overhaul step 3, docs/overhaul-plan.md).

     node helper/weekly-report.js --preview [--market NJ] [--date 2026-11-08]
       reads the jobs and writes exports/weekly-report-<date>[-<market>].html.
     node helper/weekly-report.js --send
       sends this week's email now, from Matt's Google account (helper/mail/).

   The helper sends it itself on Sundays at 18:00 (schedule.js) once its
   Gmail sign-in is saved (helper/mail/sign-in.js). It goes to weeklyTo in the
   helper's config, Matt alone until he adds the team (11-03).

     sendWeekly({ cfg, client, mail, today?, now? }) → { to, subject, id }
     lastSent(cfg) → when the last one went (weekly-sent.json in the helper's home)

     build({ properties, pitches, devProjects, changes, documents, leads, showings }, { today, market, now })
       → { subject, html, counts }   pure: no fetch, no file, no clock

   One email: a navy head with the four figures (live, in contract, closed
   this week, errors open), then, each section only when it has something:
     For Monday (the agenda, by rules), Deal dates (the next two weeks), Showings (this week's),
     New developments, Leads, What changed this week, Marketing.
   A deal date is in one place only, Deal dates: the agenda doesn't repeat it.
   Bosses get every market; an ops manager's edition is one market. Our own
   purchases (side 'buy') stay out, and a Lead (a deal at Pitch) is not a listing. No budget
   figures, and no client names (D2): job names are addresses, and notes are
   the team's own change-log lines.
   Leads (stage 11d): counts only, in the every-market edition only, from assets/js/leads.js. The week is the 7 days
   ending the day before the last good read's day; opts.nyToday is the real New York day (the read is "old" against it).
   Showings (stage 11d, part 2): how many each listing had in the week ending at opts.now, and how many of those still need
   feedback (assets/js/showings.js). Never what was said or who came. A development's unit stays out, as on its own page.
   ============================================================ */
'use strict';

const W = require('../assets/js/workspace-data.js');
const B = require('../assets/js/dev-build.js');
const WORDS = require('../assets/js/words.js');
const MK = require('../assets/js/markets.js');
const L = require('../assets/js/leads.js');
const S = require('../assets/js/showings.js');
const SINCE = require('../assets/js/since.js');
const MS = require('../assets/js/dev-milestones.js');
const CH = require('./weekly/changed.js');

const SITE = 'https://matthewgvc.github.io/workspace/';
const DEAL_KEYS = ['acceptedOfferOn', 'contractOn', 'boardPackageOn', 'boardInterviewOn', 'boardApprovedOn', 'ccOn', 'closedOn'];
// the Errors checks that are a talking point, not a typo: a deal or an exclusive needing a decision
const TEST_JOB = '1 Test St - 1A';   // the listing the sync is tested on: never news, never in a count
const AGENDA_CHECKS = ['M21', 'M34', 'M9', 'M27', 'M15', 'M28'];

function addDays(d, n) { const t = new Date(d + 'T12:00:00'); t.setDate(t.getDate() + n); return t.toISOString().slice(0, 10); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
function plain(s) { return WORDS.plain(s); }

/* the email's colours: the five GVC colours plus the site's soft ink, rule and danger (tokens.css); an email can't
   read tokens, so they are written out here once */
const C = { navy: '#00273A', sky: '#53C7DC', cyan: '#00A1C4', bone: '#E5E5E5', paper: '#EFEDE8', white: '#FFFFFF',
  soft: '#33525F', rule: '#D3D4D0', danger: '#8C3A2B' };
const SERIF = "Georgia,'Times New Roman',serif", SANS = 'Arial,Helvetica,sans-serif';

/* opts.tidy (an admin's copy, stage 13): the same email with a date beside each For Monday home, one plain line a job under What changed
   (what it moved to, the price, the date it holds now; no Asana housekeeping), and the pieces made by name. Off for Matt's own. */
const DAY_OF = { M34: 'ccOn', M9: 'exclusiveExpiresOn', M27: 'exclusiveExpiresOn' };
const NOT_NEWS = /^(Found in Asana|Asana task|Linked to Asana|Filled from Asana)|, in Asana$/;
function news(rows, jobs, week, from, now, today) {
  const by = {}, prop = {}, out = {};
  week.forEach(c => { const k = c.property_id || c.pitch_id; if (k && !{ seed: 1, match: 1, folder: 1, doc: 1 }[c.source]) (by[k] = by[k] || []).push(c); });
  (rows.properties || []).forEach(p => { prop[p.id] = p; });
  const dev = {}; (rows.devProjects || []).forEach(d => { dev[d.id] = d; });
  const add = (j, t) => { const g = out[j.name] = out[j.name] || { href: j.href, lines: [], made: [] }; if (t && !g.lines.includes(t)) g.lines.push(t); return g; };
  const seen = {}, own = {}; jobs.forEach(j => { if (j.type !== 'development') own[j.id] = true; });   // a home with a line of its own keeps its news
  jobs.filter(j => j.type === 'development').concat(jobs.filter(j => j.type !== 'development')).forEach(j => {
    const ids = [j.id].concat((j.homes || []).map(h => h.id), (dev[j.id] || {}).house_listing_id || []);
    const moved = [];
    [...new Set(ids)].filter(id => !seen[id] && (id === j.id || !own[id])).forEach(id => {
      seen[id] = true;
      const got = (by[id] || []).slice().sort((a, b) => a.at < b.at ? -1 : 1), p = prop[id];
      CH.made(got, j).forEach(t => add(j, '').made.push(t.replace(/^New /, '')));
      if (p && Date.parse(p.created_at) >= from) { add(j, j.type === 'development' ? 'A home added' : 'New on the board' + (j.stage ? ', ' + j.stage : '')); return; }
      const move = got.filter(c => c.field === 'stage')[0], cost = got.filter(c => c.field === 'price' && c.old_value != null && c.new_value != null);
      if (move && j.type !== 'development' && move.old_value && move.old_value !== j.stage) add(j, 'Moved to ' + W.stageWord(j.stage, j.kind, p && p.asana));
      if (move && j.type === 'development' && p && move.old_value && move.old_value !== p.stage) add(j, p.label + ' moved to ' + W.stageWord(p.stage, p.kind, p.asana));
      const was = cost.length && cost[0].old_value, is = cost.length && cost[cost.length - 1].new_value;
      if (cost.length && was !== is) add(j, /^9{5,}$/.test(String(was)) ? 'Price set, ' + W.money(is) : 'Price ' + W.money(was) + ' → ' + W.money(is));   // 999,999 stands in for no price yet
      if (p && !j.closed && j.stage !== 'Off market') CH.dates(got, p.milestones, today).forEach(d => moved.push({ label: p.label, d }));
      got.filter(c => !c.field && c.note && !NOT_NEWS.test(c.note)).forEach(c => add(j, c.note));
    });
    CH.homeDates(moved, j.name).forEach(d => { const g = add(j, d.text); if (d.key === 'estListingOn' && d.on) g.lists = d.short; });
  });
  SINCE.devLines({ devs: jobs.filter(j => j.type === 'development').map(j => ({ id: j.id, name: j.name, href: j.href, live: W.isLiveDev(j), row: dev[j.id] || {}, homes: [] })),
    changes: week.filter(c => c.dev_project_id && !c.property_id && (c.field !== 'facts' || c.new_value === ((dev[c.dev_project_id] || {}).facts || {}).completion)), from, now,
    phaseOf: r => MS.currentPhase(r) >= 0 ? MS.stageWord(r) : null, labels: W.DEV_LABEL, dateKeys: [], factNames: [] }).forEach(l => add(l, l.text));
  return out;
}

function build(rows, opts) {
  const today = opts.today, market = opts.market || '', weekAgo = addDays(today, -7), soon = addDays(today, 14);
  const all = W.buildJobs({ properties: rows.properties || [], pitches: rows.pitches || [], devProjects: rows.devProjects || [],
    changes: rows.changes || [], documents: rows.documents || [] }, today);
  // our own purchases (side 'buy') are never a listing of ours
  const jobs = (opts.tidy ? CH.cleanNames(all, rows) : all).filter(j => !j.archived && j.stage !== 'Archived' && j.side !== 'buy' && j.name !== TEST_JOB && (!market || j.market === market));
  const listings = jobs.filter(j => j.type === 'listing' || j.type === 'rental');
  // live developments only: a possible return or a finished one isn't work this week (0036)
  const devs = jobs.filter(j => j.type === 'development' && W.isLiveDev(j));
  // live work only (not a deal that closed): the closings, errors, agenda and changes read every deal above
  const live = listings.filter(j => !j.closed);
  const devRow = {}; (rows.devProjects || []).forEach(d => { devRow[d.id] = d; });

  /* deal dates in the next 14 days (a date is planned until its day passes) */
  const upcoming = [];
  live.forEach(j => (j.dates || []).forEach(d => {
    if (d.planned && DEAL_KEYS.includes(d.key) && d.on <= soon) upcoming.push({ job: j, label: d.label, on: d.on });
  }));
  upcoming.sort((a, b) => a.on < b.on ? -1 : a.on > b.on ? 1 : 0);

  /* closed in the last week */
  const closed = listings.filter(j => (j.stage === 'Sold' || j.stage === 'Rented') &&
    (j.dates || []).some(d => d.key === 'closedOn' && !d.planned && d.on >= weekAgo));

  /* developments: late work (oldest target first) and what is due; the ones with no schedule go on one line */
  const devLines = devs.map(j => {
    const sched = (devRow[j.id] || {}).schedule, items = sched ? B.workItems(sched) : [];
    const late = items.filter(t => B.statusOf(t, today) === 'late').sort((a, b) => a.dueOn < b.dueOn ? -1 : 1);
    return { job: j, done: items.filter(t => t.completed).length, total: items.length, late, due: items.filter(t => B.statusOf(t, today) === 'soon') };
  });
  const scheduled = devLines.filter(d => d.total).sort((a, b) => b.late.length - a.late.length || (a.job.name < b.job.name ? -1 : 1));
  const unscheduled = devLines.filter(d => !d.total && !d.job.homesListed);   // one whose every home is a listing is in the listings (D169)

  /* errors: one count for every job in this edition, and how many are over a week old */
  const errors = jobs.reduce((n, j) => n + (j.match || []).length, 0);
  const oldErrors = jobs.reduce((n, j) => n + (j.match || []).filter(m => m.since && m.since <= weekAgo).length, 0);

  /* the agenda, by rules: what needs a decision on Monday. Deal dates are their own section, not repeated here */
  const agenda = [], people = opts.tidy ? require('./roster.js').roster() : [];
  const who = j => opts.tidy ? CH.and((j.agentIds || []).map(id => people.filter(p => p.id === id)[0]).filter(Boolean).map(p => p.name.split(' ')[0])) : '';
  AGENDA_CHECKS.forEach(code => {
    const hit = listings.filter(j => (j.match || []).some(m => m.code === code));
    if (opts.tidy && code === 'M34') live.forEach(j => { const k = j.type === 'listing' && W.closingDate(j, today); if (k && k.on && k.on < today && k.label === 'Contract closing' && !hit.includes(j)) hit.push(j); });   // the days before the Errors line starts too
    const dayFor = j => { const m = (j.match || []).filter(x => x.code === code)[0]; return (!opts.tidy ? '' : m && m.values ? m.values[DAY_OF[code]] : code === 'M34' ? (W.closingDate(j, today) || {}).on : '') || ''; };
    if (opts.tidy) hit.sort((a, b) => dayFor(a) < dayFor(b) ? 1 : dayFor(a) > dayFor(b) ? -1 : 0);   // newest first
    const on = j => { const d = dayFor(j); return [who(j), d ? CH.day(d, today) : ''].filter(Boolean).join(', '); };
    if (hit.length) agenda.push({ title: opts.tidy && code === 'M28' ? 'Sold or rented, still open in Asana' : WORDS.check(code), jobs: hit.map(j => ({ job: j, note: on(j) })) });
  });
  if (opts.tidy) {   // a unit in a building closes when the building does, so it isn't asked about
    const none = live.filter(j => j.type === 'listing' && j.stage === 'In contract' && (!j.devProjectId || j.ownListing) && !(W.closingDate(j, today) || {}).on);
    if (none.length) agenda.splice(agenda.length && agenda[0].title === WORDS.check('M34') ? 1 : 0, 0, { title: 'In contract, no closing date', jobs: none.map(j => ({ job: j, note: who(j) })) });
  }
  const lateDevs = scheduled.filter(d => d.late.length);
  if (lateDevs.length) agenda.push({ title: 'Development work past target', jobs: lateDevs.map(d => ({ job: d.job, note: String(d.late.length) })) });
  if (oldErrors) agenda.push({ title: 'Errors open over a week', text: oldErrors + ' of the ' + errors + ' on the Errors page' });

  /* what changed this week, by job */
  // what a boss reads: notes, stage and price moves, deal dates, joining a development; pieces made go under Marketing.
  // A development move shows its title alone: its note is the team's housekeeping, not news
  const KEEP = c => !c.field || ['stage', 'price', 'originalPrice', 'dev_project_id', 'milestones'].includes(c.field) || DEAL_KEYS.concat(['listedOn', 'exclusiveOn', 'exclusiveExpiresOn']).includes(c.field);
  const week7 = (rows.changes || []).filter(c => c.at >= weekAgo);
  const changes = W.recentChanges(week7.filter(KEEP).map(c => c.field === 'dev_project_id' ? Object.assign({}, c, { note: null }) : c), jobs, 200);
  const made = {};
  W.recentChanges(week7.filter(c => /^piece:/.test(c.field || '')), jobs, 200).forEach(c => { made[c.job] = made[c.job] || { href: c.href }; });
  const byJob = {};
  changes.forEach(c => {
    const g = byJob[c.job] = byJob[c.job] || { href: c.href, lines: [] }, line = plain(c.title + (c.note ? ': ' + c.note : ''));
    if (!g.lines.includes(line)) g.lines.push(line);
  });

  let lists = [];
  if (opts.tidy) {
    const at = opts.now ? new Date(opts.now).getTime() : Date.parse(today + 'T23:59:59Z'), n = news(rows, jobs, week7, at - SINCE.WEEK, at, today);
    lists = Object.keys(n).filter(k => n[k].lists && n[k].lines.length === 1).sort().map(k => ({ name: k, href: n[k].href, text: n[k].lists }));
    lists.forEach(x => { n[x.name].lines = []; });
    [byJob, made].forEach(o => Object.keys(o).forEach(k => { delete o[k]; }));
    Object.keys(n).forEach(k => {
      if (n[k].lines.length) byJob[k] = { href: n[k].href, lines: n[k].lines.map(plain) };
      if (n[k].made.length) made[k] = { href: n[k].href, what: n[k].made.join(', ') };
    });
  }

  const stale = live.filter(j => (j.stalePieces || []).length);
  const s = W.overviewStats(live);
  const counts = { live: s.live, contract: s.contract, closed: closed.length, upcoming: upcoming.length, agenda: agenda.length, errors };

  const whole = n => opts.tidy && String(n).length < 28 ? 'white-space:nowrap;' : '';   // an address stays on one line
  /* the email: tables and inline styles only, so Gmail and Outlook lay it out the same */
  const link = j => j ? '<a href="' + esc(SITE + j.href) + '" style="' + whole(j.name) + 'color:' + C.navy + ';font-weight:bold;text-decoration:none;border-bottom:1px solid ' + C.sky + '">' + esc(j.name) + '</a>' : '';
  const muted = t => '<span style="color:' + C.soft + '">' + t + '</span>';
  const sec = (title, body, note) => body ? '<tr><td style="padding:32px 40px 0">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>' +
    '<td style="font:normal 22px/1.2 ' + SERIF + ';color:' + C.navy + ';padding-bottom:8px;border-bottom:2px solid ' + C.navy + '">' + esc(title) + '</td>' +
    '<td align="right" style="font:11px/1.2 ' + SANS + ';letter-spacing:.08em;text-transform:uppercase;color:' + C.soft + ';padding-bottom:10px;border-bottom:2px solid ' + C.navy + '">' + (note ? esc(note) : '') + '</td>' +
    '</tr></table>' + body + '</td></tr>' : '';
  // a list of rows: a narrow left cell (a date, a count) and the line itself, with hairlines between
  const rowsOf = items => items.length ? '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' + items.map((i, n) =>
    '<tr><td valign="top" width="' + (i.lead == null ? 0 : 84) + '" style="padding:10px 0;' + (n ? 'border-top:1px solid ' + C.rule + ';' : '') +
    'font:bold 12px/1.5 ' + SANS + ';letter-spacing:.04em;text-transform:uppercase;color:' + C.soft + '">' + (i.lead == null ? '' : i.lead) + '</td>' +
    '<td valign="top" style="padding:10px 0;' + (n ? 'border-top:1px solid ' + C.rule + ';' : '') + 'font:15px/1.5 ' + SANS + ';color:' + C.navy + '">' + i.body + '</td></tr>').join('') + '</table>' : '';
  const bar = (done, total) => {
    const w = Math.max(1, Math.round(done / total * 100));
    return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 2px"><tr>' +
      '<td width="' + w + '%" height="6" style="background:' + C.cyan + ';font-size:0;line-height:0">&nbsp;</td>' +
      (w < 100 ? '<td height="6" style="background:' + C.bone + ';font-size:0;line-height:0">&nbsp;</td>' : '') + '</tr></table>';
  };
  const where = market ? MK.name(market) : 'Every market';
  const figure = (n, label, warn) => '<td width="25%" valign="top" style="padding:16px 0 0">' +
    '<div style="font:normal 34px/1 ' + SERIF + ';color:' + (warn ? C.sky : C.paper) + '">' + n + '</div>' +
    '<div style="font:11px/1.4 ' + SANS + ';letter-spacing:.08em;text-transform:uppercase;color:' + C.sky + ';padding-top:6px">' + label + '</div></td>';

  // the inbox preview line: the week in a phrase, so the email is worth opening before it is opened
  const preview = [upcoming.length ? upcoming.length + ' deal date' + (upcoming.length === 1 ? '' : 's') + ' in the next two weeks' : 'No deal dates in the next two weeks',
    agenda.length ? agenda.length + ' topic' + (agenda.length === 1 ? '' : 's') + ' for Monday' : null, closed.length ? closed.length + ' closed' : null].filter(Boolean).join(' · ');

  const count = code => ((agenda.filter(a => a.title === WORDS.check(code))[0] || {}).jobs || []).length, some = (n, one, more, end) => n ? n + ' ' + (n === 1 ? one : more) + ' ' + end : null;
  const tidyPreview = [some(count('M34'), 'closing', 'closings', 'past due'), some(count('M9'), 'exclusive', 'exclusives', 'ended'), some(count('M27'), 'exclusive', 'exclusives', 'ending'),
    some(upcoming.length, 'deal date', 'deal dates', 'ahead')].filter(Boolean).join(' · ');

  const agendaBody = rowsOf(agenda.map(a => ({ body: '<b>' + esc(a.title) + '</b><br>' + (a.text ? muted(esc(a.text).replace('Errors page', opts.tidy ? '<a href="' + SITE + 'match/" style="color:' + C.navy + '">Errors page</a>' : 'Errors page')) :
    a.jobs.map(x => link(x.job) + (x.note ? ' ' + muted('(' + esc(x.note) + ')') : '')).join(', ')) })));
  const dealsBody = rowsOf(upcoming.map(u => ({ lead: esc(W.fmtDay(u.on)), body: link(u.job) + ' ' + muted('· ' + esc(u.label)) })));
  const devBody = scheduled.length || unscheduled.length ? rowsOf(scheduled.map(d => ({ body: link(d.job) +
    '<span style="float:right;font:13px ' + SANS + ';color:' + C.soft + '">' + d.done + ' of ' + d.total + ' done</span>' + bar(d.done, d.total) +
    '<span style="font-size:13px;color:' + C.soft + '">' + [d.late.length ? '<b style="color:' + C.danger + '">' + d.late.length + ' past target</b>, oldest ' +
      esc(d.late.slice(0, 2).map(t => t.name.trim() + ' (' + (opts.tidy ? CH.day(t.dueOn, today) : W.fmtDay(t.dueOn)) + ')').join(', ')) : null,
    d.due.length ? d.due.length + ' due in the next two weeks' : null, !d.late.length && !d.due.length ? 'nothing due in the next two weeks' : null].filter(Boolean).join(' · ') + '</span>' }))
      .concat(unscheduled.length ? [{ body: '<b>No schedule linked yet</b><br>' + unscheduled.map(d => link(d.job)).join(', ') }] : [])) : '';
  // jobs with the very same change (four houses joining developments) share one row
  const sameText = {};
  Object.keys(byJob).sort().forEach(n => {
    const t = byJob[n].lines.slice(0, 4).join('; ') + (byJob[n].lines.length > 4 ? '; and ' + (byJob[n].lines.length - 4) + ' more' : '');
    (sameText[t] = sameText[t] || []).push(n);
  });
  const jobLink = n => '<a href="' + esc(SITE + byJob[n].href) + '" style="' + whole(n) + 'color:' + C.navy + ';font-weight:bold;text-decoration:none;border-bottom:1px solid ' + C.sky + '">' + esc(n) + '</a>';
  const changedBody = rowsOf(Object.keys(sameText).sort((x, y) => sameText[x][0] < sameText[y][0] ? -1 : 1).map(t => ({ body: sameText[t].map(jobLink).join(', ') + '<br>' + muted(esc(t)) })).concat(lists.length ? [{ body: '<b>Expected listing dates set or moved</b><br>' + lists.map(x => link(x) + ' ' + muted('(' + esc(x.text) + ')')).join(', ') }] : []));
  /* leads: counts per place per day, every-market edition only; a read that failed (rows.leads null) draws nothing */
  const leadsBody = market ? '' : (() => {
    const lead = rows.leads, ny = opts.nyToday || today;
    if (!lead || !lead.state) return '';
    const m = L.mode(lead.state, ny);
    if (m === 'off') return '';
    if (m === 'down') return rowsOf([{ body: muted(esc(L.UNAVAILABLE)) }]);
    const readDay = lead.state.readDay, to = L.addDays(readDay, -1), from = L.addDays(to, -6), year = +today.slice(0, 4);
    const places = lead.places || [], n = {};
    (lead.days || []).filter(r => String(r.day).slice(0, 10) >= from && String(r.day).slice(0, 10) <= to).forEach(r => { n[r.door_id] = (n[r.door_id] || 0) + (+r.n || 0); });
    const lines = devs.slice().sort((a, b) => a.name < b.name ? -1 : 1).map(d => {
      const mine = places.filter(p => p.devId === d.id && !p.unnamed), byDoor = mine.map(p => ({ label: p.label, n: n[p.id] || 0 }));
      return L.emailLine({ name: d.name, total: byDoor.reduce((t, x) => t + x.n, 0), from, to, byDoor, placeCount: mine.length,
        quiet: m === 'ok' ? L.quietPlaces(mine, readDay) : [], year });
    }).filter(Boolean);
    if (m === 'ok' && !lines.length) return '';
    return rowsOf((m === 'stale' ? [{ body: muted(esc(L.emailUpdated(readDay, year))) }] : []).concat(lines.map(t => ({ body: esc(t) }))));
  })();
  /* showings: the week's count per listing; a read that failed (rows.showings null) draws nothing */
  const showingsBody = (() => {
    const sh = rows.showings;
    if (!sh || !opts.now) return '';
    const houses = new Set((rows.devProjects || []).map(d => d.house_listing_id).filter(Boolean));
    const owner = {};
    listings.forEach(j => { if (!j.devProjectId || j.ownListing || houses.has(j.id)) owner[j.id] = j; });
    devs.forEach(j => { (j.homes || []).forEach(h => { owner[h.id] = h; }); if (j.house) owner[j.house.id] = j; });
    const list = S.join(sh.events, sh.typed), wait = new Set(S.waiting(list, sh.feedback, today)), by = {};
    S.week(list, opts.now).forEach(e => {
      if (!owner[e.property_id]) return;
      const g = by[e.property_id] = by[e.property_id] || { job: owner[e.property_id], n: 0, need: 0 };
      g.n++; if (wait.has(e)) g.need++;
    });
    return rowsOf(Object.keys(by).map(k => by[k]).sort((a, b) => a.job.name < b.job.name ? -1 : 1).map(g => ({ body: link(g.job) + ': ' +
      g.n + (g.n === 1 ? ' showing' : ' showings') + (g.need ? ', ' + g.need + (g.need === 1 ? ' needs feedback' : ' need feedback') : '') })));
  })();
  const newsletterBody = rowsOf(rows.newsletter && !market ? [{ body: esc(rows.newsletter) }] : []);   // only when something is wrong
  const marketingBody = rowsOf((Object.keys(made).length ? [{ body: '<b>Made this week</b><br>' + Object.keys(made).sort().map(n => link({ href: made[n].href, name: n }) + (made[n].what ? ' ' + muted('(' + esc(made[n].what) + ')') : '')).join(', ') }] : [])
    .concat(stale.length ? [{ body: '<b>Out of date</b><br>' + stale.map(j => link(j) + ' ' + muted('(' + esc(j.stalePieces.map(p => p.label).join(', ')) + ')')).join(', ') }] : []));

  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="color-scheme" content="light only"><title>' + esc('Week to ' + W.fmtDay(today)) + '</title>' +
    (opts.tidy ? '<style>@media (max-width:520px){.out{padding:0!important}.in td[style*="32px 40px"],.in td[style*="28px 40px"],.in td[style*="36px 40px"]{padding-left:20px!important;padding-right:20px!important}}</style>' : '') + '</head>' +
    '<body style="margin:0;padding:0;background:' + C.bone + '">' +
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:' + C.bone + '">' + esc(opts.tidy && tidyPreview || preview) + '</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' + C.bone + '"><tr><td' + (opts.tidy ? ' class="out"' : '') + ' align="center" style="padding:24px 12px">' +
    '<table' + (opts.tidy ? ' class="in"' : '') + ' role="presentation" width="640" cellpadding="0" cellspacing="0" style="width:100%;max-width:640px;background:' + C.paper + '">' +
    /* the navy head: the team, the week, the four figures */
    '<tr><td style="background:' + C.navy + ';padding:28px 40px 28px">' +
    '<div style="font:bold 12px/1 ' + SANS + ';letter-spacing:.24em;text-transform:uppercase;color:' + C.paper + '">The GVC Team</div>' +
    '<div style="height:1px;background:' + C.cyan + ';margin:14px 0 18px;font-size:0;line-height:0">&nbsp;</div>' +
    '<div style="font:12px/1 ' + SANS + ';letter-spacing:.08em;text-transform:uppercase;color:' + C.cyan + '">' + esc(where) + '</div>' +
    '<h1 style="margin:8px 0 0;font:normal 34px/1.15 ' + SERIF + ';color:' + C.paper + '">The week to ' + esc(W.fmtDay(today)) + '</h1>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px"><tr>' +
    figure(s.live, 'Active') + figure(s.contract, 'In contract') + figure(closed.length, opts.tidy ? 'Closed 7\u00a0days' : 'Closed this week') + figure(errors, opts.tidy ? 'To fix' : 'Errors open', errors > 0) +
    '</tr></table></td></tr>' +
    sec('For Monday', agendaBody, agenda.length ? agenda.length + ' topic' + (agenda.length === 1 ? '' : 's') : '') +
    sec('Deal dates', dealsBody, 'next two weeks') +
    sec('Showings', showingsBody, 'this week') +
    sec('New developments', devBody, devs.length + ' in work') +
    sec(L.EMAIL_HEAD, leadsBody, L.EMAIL_NOTE) +
    sec('What changed this week', changedBody) +
    sec('Marketing', marketingBody) +
    sec('Needs a look', newsletterBody) +
    (agendaBody || dealsBody || showingsBody || devBody || leadsBody || changedBody || marketingBody || newsletterBody ? '' : '<tr><td style="padding:32px 40px 0;font:15px/1.5 ' + SANS + ';color:' + C.soft + '">A quiet week: nothing to report.</td></tr>') +
    '<tr><td style="padding:36px 40px 32px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>' +
    '<td style="background:' + C.navy + ';padding:12px 22px"><a href="' + SITE + '" style="font:bold 13px/1 ' + SANS + ';letter-spacing:.06em;text-transform:uppercase;color:' + C.paper + ';text-decoration:none">Open the workspace</a></td>' +
    '</tr></table>' +
    '<p style="margin:18px 0 0;font:12px/1.5 ' + SANS + ';color:' + C.soft + '">Sent every Sunday evening. Questions or something wrong? Reply to this email and it reaches Matt.</p>' +
    '</td></tr></table></td></tr></table></body></html>';
  if (opts.tidy) return { subject: 'GVC week to ' + W.fmtDay(today) + (tidyPreview ? ': ' + tidyPreview.split(' · ').slice(0, 2).join(', ') : ''), html: html.replace(/>The week to (\d+) (\w+)/, '>The week to $1&nbsp;$2'), counts };
  return { subject: 'GVC week to ' + W.fmtDay(today) + (market ? ' · ' + MK.name(market) : ''), html, counts };
}

const MATT = 'matthew@gvcrealestateteam.com';
const sentFile = cfg => require('path').join(cfg.home || '', 'weekly-sent.json');
function lastSent(cfg) { try { return new Date(JSON.parse(require('fs').readFileSync(sentFile(cfg), 'utf8')).at); } catch (e) { return null; } }

// the last second of a New York day, for a preview of a past week
function endOfDay(day) {
  const next = L.addDays(day, 1);
  return ['T04:00:00Z', 'T05:00:00Z'].map(t => new Date(Date.parse(next + t) - 1000)).filter(d => L.nyDay(d) === day).pop();
}

async function readRows(db, now) {
  const [properties, pitches, devProjects, changes, documents] = await Promise.all([
    db.select('properties'), db.select('pitches'), db.select('dev_projects'),
    db.select('changes', null, '*', { order: 'at.desc', where: ['at=gte.' + new Date(new Date(now).getTime() - 30 * 864e5).toISOString()] }), db.select('documents').catch(() => [])
  ]);
  return { properties: properties.filter(p => p.stage), pitches, devProjects, changes, documents, leads: await readLeads(db), showings: await readShowings(db, now) };
}

/* the lead counts, or null when they can't be read (the email then says nothing about leads, and still goes out): the state
   first; nothing more is read before the counts were ever on. Counts per place per day only, never a person */
async function readLeads(db) {
  try {
    const state = L.stateOf(await db.select('lead_state'));
    if (!state) return null;
    if (state.status !== 'on' && !state.everOn) return { state };
    const places = L.placesOf(await db.select('lead_doors', null, 'id,label,dev_project_id,paused,unnamed,last_lead_day,lead_days_ever,usual_gap_days'));
    if (!places) return null;
    if (!state.readDay) return { state, places, days: [] };
    const to = L.addDays(state.readDay, -1);
    const days = await db.select('lead_days', null, 'door_id,day,n', { limit: 2000, where: ['day=gte.' + L.addDays(to, -6), 'day=lte.' + to] });
    return Array.isArray(days) ? { state, places, days } : null;
  } catch (e) { return null; }
}

/* the showings of the 15 days ending at `now`, or null when any of it can't be read (the email then says nothing about them).
   No title, place or name is asked for, and of the workspace's feedback only which showing it is on */
async function readShowings(db, now) {
  if (!now) return null;
  try {
    const last = L.nyDay(now), first = L.addDays(last, -14), CHUNK = 50;
    const events = await db.select('calendar_events', { kind: 'listing_showing' }, 'event_key,kind,starts_at,ends_at,cancelled,market,property_id,notes_feedback',
      { limit: 500, order: 'starts_at.desc', where: ['starts_at=gte.' + first + 'T00:00:00Z', 'starts_at=lte.' + new Date(now).toISOString()] });
    const typed = await db.select('typed_showings', null, 'id,event_key,property_id,shown_on,separate,created_at',
      { limit: 500, order: 'shown_on.desc', where: ['shown_on=gte.' + first, 'shown_on=lte.' + last] });
    const ids = [...new Set(events.concat(typed).map(e => e.property_id).filter(Boolean))], feedback = [];
    for (let i = 0; i < ids.length; i += CHUNK) {
      const got = await db.select('showing_feedback', null, 'id,event_key,created_at', { where: ['property_id=in.(' + ids.slice(i, i + CHUNK).join(',') + ')'] });
      got.forEach(f => feedback.push({ event_key: f.event_key, created_at: f.created_at, text: 'said' }));   // a line is never blank (0032), so that it is there is enough
    }
    return { events, typed, feedback };
  } catch (e) { return null; }
}

/* what is wrong with the Delray newsletter's sign-ups, or '': counts only, and it never stops the email */
function newsletterLine(home, now) {
  try { return require('./mailerlite/newsletter.js').status(home, now); } catch (e) { return ''; }
}

// every market in one email for now; per-market editions are stage 13
async function sendWeekly(o) {
  const to = [].concat(o.cfg.weeklyTo || MATT);
  const now = o.now || new Date();
  const rows = await readRows(o.client, now);
  rows.newsletter = newsletterLine(o.cfg.home, now);
  const r = build(rows, { now, today: o.today || W.today(), nyToday: o.nyToday || L.nyDay(new Date()) });
  const id = await o.mail.send({ to, subject: r.subject, html: r.html });
  require('fs').writeFileSync(sentFile(o.cfg), JSON.stringify({ at: new Date().toISOString(), to, subject: r.subject }));
  return { to, subject: r.subject, id };
}

async function main(argv) {
  const fs = require('fs'), path = require('path');
  const cfg = require('./config.js').loadConfig();
  const db = require('./supabase.js').createClient(cfg);
  if (!db.ready()) { console.log('No helper account yet.'); return; }
  if (argv.includes('--send')) {
    const mail = require('./mail/gmail.js').createMail(cfg);
    if (!mail.ready()) { console.log('No Gmail sign-in yet: run node helper/mail/sign-in.js'); return; }
    const s = await sendWeekly({ cfg, client: db, mail });
    console.log('Sent "' + s.subject + '" to ' + s.to.join(', '));
    return;
  }
  if (!argv.includes('--preview')) { console.log('Use --preview (writes a file) or --send (emails it now).'); return; }
  const arg = k => { const i = argv.indexOf(k); return i !== -1 ? argv[i + 1] : null; };
  const market = arg('--market'), today = arg('--date') || W.today();
  if (market && !MK.get(market)) { console.log('Unknown market ' + market + ': use ' + MK.CODES.join(', ')); return; }
  const now = arg('--date') ? endOfDay(today) : new Date();
  const r = build(await readRows(db, now), { now, today, market, nyToday: L.nyDay(new Date()) });
  const out = path.join(__dirname, '..', 'exports', 'weekly-report-' + today + (market ? '-' + market : '') + '.html');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, r.html);
  console.log(r.subject + '\n' + JSON.stringify(r.counts) + '\nWritten: ' + out);
}

if (require.main === module) main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exit(1); });
module.exports = { build, sendWeekly, lastSent, readRows, endOfDay };
