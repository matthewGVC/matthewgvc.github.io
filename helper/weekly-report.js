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
       → { subject, html, images, counts }   pure: no fetch, no file, no clock. opts.photos: weekly/photos.js's map

   One email, for Matt and for an admin alike, in the look every weekly email shares (weekly/layout.js): the four figures (active, in contract,
   closed this week, errors open), then, each section only when it has something:
     For Monday (what needs a decision, by rules, each home with its date, whose it is, and what Elliman shows where the Errors page says it differs), Deal dates (the next two weeks), Showings (this week's),
     New developments, Leads, What changed this week (one plain line a job: what it moved to, the price, the date it holds now), Marketing.
   A deal date is in one place only, Deal dates, and a development's late steps are only under New developments: the agenda repeats neither.
   Bosses get every market; an ops manager's edition is one market. Our own
   purchases (side 'buy') stay out, and a Lead (a deal at Pitch) is not a listing. No budget
   figures, and no client names (D2): job names are addresses, and notes are
   the team's own change-log lines.
   Leads (stage 11d): counts only, in the every-market edition only, from assets/js/leads.js. The week is the 7 days
   ending the day before the last good read's day; opts.nyToday is the real New York day (the read is "old" against it).
   Showings (stage 11d, part 2): how many each listing had in the week ending at opts.now, and how many of those still need
   feedback (assets/js/showings.js). Never what was said or who came. A development's unit stays out, as it does of the listings here.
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
const PH = require('./weekly/photos.js');
const { page, esc, keep, link: anchor, C, SANS, T } = require('./weekly/layout.js');

const SITE = 'https://matthewgvc.github.io/workspace/';
const DRIVE = 'G:\\Shared drives';   // the photos our team picked, read only
const DEAL_KEYS = ['acceptedOfferOn', 'contractOn', 'boardPackageOn', 'boardInterviewOn', 'boardApprovedOn', 'ccOn', 'closedOn'];
// the Errors checks that are a talking point, not a typo: a deal or an exclusive needing a decision
const TEST_JOB = '1 Test St - 1A';   // the listing the sync is tested on: never news, never in a count
const AGENDA_CHECKS = ['M21', 'M34', 'M9', 'M27', 'M15', 'M28'];

function addDays(d, n) { const t = new Date(d + 'T12:00:00'); t.setDate(t.getDate() + n); return t.toISOString().slice(0, 10); }
function plain(s) { return WORDS.plain(s); }

/* the last 7 days, a line at a time: Asana's own housekeeping is not news */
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
      if (p && Date.parse(p.created_at) >= from) { add(j, j.type === 'development' ? 'A home added' : 'New on the board' + (j.stage ? ', ' + plain(W.stageShown(j, p.asana)) : '')); return; }
      const move = got.filter(c => c.field === 'stage')[0], cost = got.filter(c => c.field === 'price' && c.old_value != null && c.new_value != null);
      if (move && j.type !== 'development' && move.old_value && move.old_value !== j.stage) add(j, 'Moved to ' + W.stageWord(j.stage, j.kind, p && p.asana));
      if (move && j.type === 'development' && p && move.old_value && move.old_value !== p.stage) add(j, p.label + ' moved to ' + W.stageWord(p.stage, p.kind, p.asana));
      const was = cost.length && cost[0].old_value, is = cost.length && cost[cost.length - 1].new_value;
      if (cost.length && was !== is) add(j, /^9{5,}$/.test(String(was)) ? 'Price set, ' + W.money(is) : 'Price ' + W.money(was) + ' → ' + W.money(is));   // 999,999 stands in for no price yet
      if (p && !j.closed && j.stage !== 'Off market') CH.dates(got, p.milestones, today).forEach(d => moved.push({ label: p.label, d }));
      got.filter(c => !c.field && c.note && !NOT_NEWS.test(c.note)).forEach(c => add(j, c.note));
    });
    CH.homeDates(moved, j.baseName || j.name).forEach(d => { const g = add(j, d.text); if (d.key === 'estListingOn' && d.on) g.lists = d.short; });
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
  const jobs = CH.ownNames(CH.cleanNames(all, rows), rows).filter(j => !j.archived && j.stage !== 'Archived' && j.side !== 'buy' && j.name !== TEST_JOB && (!market || j.market === market));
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
    // a live one where nothing can be late is one whose Asana project was deleted: its dates are old, so none is late or due
    const gone = !MS.canBeLate(devRow[j.id]), when = k => gone ? [] : items.filter(t => B.statusOf(t, today) === k);
    const late = when('late').sort((a, b) => a.dueOn < b.dueOn ? -1 : 1);
    return { job: j, done: items.filter(t => t.completed).length, total: items.length, late, due: when('soon'), gone };
  });
  const scheduled = devLines.filter(d => d.total && !(d.job.homesListed && d.done === d.total))   // built, and every home a listing: it is in the listings
    .sort((a, b) => b.late.length - a.late.length || (a.job.name < b.job.name ? -1 : 1));
  const unscheduled = devLines.filter(d => !d.total && !d.job.homesListed);   // one whose every home is a listing is in the listings (D169)

  /* errors: one count for every job in this edition, and how many are over a week old */
  const errors = jobs.reduce((n, j) => n + (j.match || []).length, 0);
  const oldErrors = jobs.reduce((n, j) => n + (j.match || []).filter(m => m.since && m.since <= weekAgo).length, 0);

  /* the agenda, by rules: what needs a decision on Monday. Deal dates are their own section, not repeated here */
  const agenda = [], people = require('./roster.js').roster();
  const who = j => CH.and((j.agentIds || []).map(id => people.filter(p => p.id === id)[0]).filter(Boolean).map(p => p.name.split(' ')[0]));
  const gid = {}; (rows.properties || []).forEach(p => { gid[p.id] = p.asana_gid; });
  const picOf = j => [j.id].concat((devRow[j.id] || {}).house_listing_id || [], (j.homes || []).map(h => h.id)).filter(id => opts.photos && opts.photos.has(id))[0];
  // what Elliman shows, where the Errors page has a line for it: on the home's own row, or in a group of its own for one named nowhere else
  const onElliman = j => CH.elliman(j, rows.changes, today), named = {};
  const home = j => { const then = named[j.id] ? '' : onElliman(j); named[j.id] = true; return { name: j.name, href: SITE + j.href, photo: picOf(j), then }; };   // said once, on the first
  const codeOf = m => m.code === 'M27' && m.values && m.values.exclusiveExpiresOn < today ? 'M9' : m.code;   // it has ended since the line was stored
  AGENDA_CHECKS.forEach(code => {
    const hit = listings.filter(j => (j.match || []).some(m => codeOf(m) === code));
    if (code === 'M34') live.forEach(j => { const k = j.type === 'listing' && W.closingDate(j, today); if (k && k.on && k.on < today && k.label === 'Contract closing' && !hit.includes(j)) hit.push(j); });   // the days before the Errors line starts too
    const dayFor = j => { const m = (j.match || []).filter(x => codeOf(x) === code)[0]; return (m && m.values ? m.values[DAY_OF[code]] : code === 'M34' ? (W.closingDate(j, today) || {}).on : '') || ''; };
    hit.sort((a, b) => dayFor(a) < dayFor(b) ? 1 : dayFor(a) > dayFor(b) ? -1 : 0);   // newest first
    const soon1 = d => code === 'M27' && d >= today && d <= addDays(today, 7), VERB = { M34: 'was due ', M9: 'ended ', M27: 'ends ' };
    if (hit.length) agenda.push({ title: code === 'M28' ? 'Sold or rented, still open in Asana' : WORDS.check(code), list: code === 'M28',
      rows: hit.map(j => { const d = dayFor(j), h = home(j); return Object.assign(h, { text: who(j), side: d ? (VERB[code] || '') + (soon1(d) ? W.fmtWeekday(d) : CH.day(d, today)) : '', hot: !!d && soon1(d) }, code === 'M28' ? Object.assign({ text: [who(j), h.then].filter(Boolean).join('. ') }, gid[j.id] ? { href: 'https://app.asana.com/0/0/' + gid[j.id] } : {}) : {}); }) });
  });
  // a unit in a building closes when the building does, so it isn't asked about
  const none = live.filter(j => (!j.devProjectId || j.ownListing) && CH.noClosing(j, today));
  if (none.length) agenda.splice(agenda.length && agenda[0].title === WORDS.check('M34') ? 1 : 0, 0, { title: 'In contract, no closing date', rows: none.map(j => Object.assign(home(j), { text: who(j) })) });
  const differ = listings.filter(j => !named[j.id] && !W.goneNow(j) && onElliman(j));   // a building's unit Elliman dropped is in no figure
  // a house drawn as its development keeps its lines there, each marked with whose it is
  const folded = jobs.filter(j => j.type === 'development').reduce((out, j) => {
    const homes = {}; (j.match || []).forEach(m => { const id = m.owner && m.owner.id; if (id && !named[id]) (homes[id] = homes[id] || []).push(m); });
    return out.concat(Object.keys(homes).map(id => {
      const p = (rows.properties || []).filter(x => x.id === id)[0] || {}, no = /\bHouse \d+\b/.exec(p.label || '');
      return Object.assign(home(j), { text: no ? no[0] : '', then: CH.elliman({ id, kind: p.kind, match: homes[id] }, rows.changes, today) });
    }).filter(r => r.then));
  }, []);
  const apart = differ.map(j => Object.assign(home(j), { text: who(j) })).concat(folded);
  if (apart.length) agenda.push({ title: 'Different on Elliman', say: 'The figures above go by the stage in Asana.', rows: apart });
  if (oldErrors) agenda.push({ title: 'Errors open over a week', say: oldErrors + ' of the ' + errors + ' on the Errors page', rows: [], go: { text: 'Open the Errors page', href: SITE + 'match/' } });

  /* what changed this week, by job */
  const week7 = (rows.changes || []).filter(c => c.at >= weekAgo);
  const at = opts.now ? new Date(opts.now).getTime() : Date.parse(today + 'T23:59:59Z'), said = news(rows, jobs, week7, at - SINCE.WEEK, at, today), byJob = {}, made = {};
  const lists = Object.keys(said).filter(k => said[k].lists && said[k].lines.length === 1).sort().map(k => ({ name: k, href: said[k].href, text: said[k].lists }));
  lists.forEach(x => { said[x.name].lines = []; });
  Object.keys(said).forEach(k => {
    if (said[k].lines.length) byJob[k] = { href: said[k].href, lines: said[k].lines.map(plain) };
    if (said[k].made.length) made[k] = { href: said[k].href, what: said[k].made.join(', ') };
  });

  const stale = live.filter(j => (j.stalePieces || []).length);
  const s = W.overviewStats(live.filter(j => !W.goneNow(j)));   // a unit Elliman has dropped is not said to be active
  const counts = { live: s.live, contract: s.contract, closed: closed.length, upcoming: upcoming.length, agenda: agenda.length, errors };

  /* the sections with a shape of their own; the rest is layout.js's */
  const link = j => j ? anchor(j.name, SITE + j.href) : '', muted = t => '<span style="color:' + C.soft + '">' + t + '</span>';
  // a list of rows with hairlines between; lead: a date in a narrow left column
  const rowsOf = items => items.length ? T + 'width="100%">' + items.map((i, n) => {
    const line = 'padding:' + (n ? 11 : 0) + 'px 0 11px;' + (n ? 'border-top:1px solid ' + C.rule + ';' : '');
    return '<tr>' + (i.lead == null ? '' : '<td valign="top" width="72" style="' + line + 'font:bold 15px/1.55 ' + SANS + ';color:' + C.navy + ';white-space:nowrap">' + i.lead + '</td>') +
      '<td valign="top" style="' + line + 'font:15px/1.55 ' + SANS + ';color:' + C.navy + '">' + i.body + '</td></tr>';
  }).join('') + '</table>' : '';
  const bar = (done, total) => {
    const w = Math.max(1, Math.round(done / total * 100));
    return T + 'width="100%" style="margin:8px 0 6px"><tr>' +
      '<td width="' + w + '%" height="6" style="background:' + C.cyan + ';font-size:0;line-height:0">&nbsp;</td>' +
      (w < 100 ? '<td height="6" style="background:' + C.rule + ';font-size:0;line-height:0">&nbsp;</td>' : '') + '</tr></table>';
  };
  const where = market ? MK.name(market) : 'Every market';
  // a deadline still ahead comes before the ones already missed
  agenda.sort((a, b) => b.rows.some(r => r.hot) - a.rows.some(r => r.hot));
  // the inbox preview line: the week in a phrase, so the email is worth opening before it is opened
  const count = code => ((agenda.filter(a => a.title === WORDS.check(code))[0] || {}).rows || []).length, some = (n, one, more, end) => n ? n + ' ' + (n === 1 ? one : more) + ' ' + end : null;
  const WAYS = { M34: ['closing', 'closings', 'past due'], M9: ['exclusive', 'exclusives', 'ended'], M27: ['exclusive', 'exclusives', 'ending'] };
  const inOrder = agenda.map(a => Object.keys(WAYS).filter(c => WORDS.check(c) === a.title)[0]).filter(Boolean);
  const preview = [...inOrder.map(c => some(count(c), ...WAYS[c])),
    some(upcoming.length, 'deal date', 'deal dates', 'ahead')].filter(Boolean).join(' · ');

  const dealsBody = rowsOf(upcoming.map(u => ({ lead: keep(W.fmtDay(u.on)), body: link(u.job) + '<br>' + muted(esc(u.label)) })));
  const devBody = scheduled.length || unscheduled.length ? rowsOf(scheduled.map(d => ({ body: link(d.job) +
    ' &nbsp;' + muted(d.done + ' of ' + d.total + ' done' + (d.job.homesListed ? ', counted in the listings' : '')) + bar(d.done, d.total) +
    '<span style="color:' + C.soft + '">' + [d.late.length ? '<b style="color:' + C.danger + '">' + d.late.length + ' past target</b>, oldest ' +
      keep(d.late.slice(0, 1).map(t => t.name.trim() + ' (' + CH.day(t.dueOn, today) + ')').join(', ')) : null,
    d.due.length ? d.due.length + ' due in the next two weeks' : null, d.gone ? 'its Asana project was deleted, so its dates may be old' : !d.late.length && !d.due.length ? 'nothing due in the next two weeks' : null].filter(Boolean).join('. ') + '</span>' }))
      .concat(unscheduled.length ? [{ body: '<b>No schedule linked yet</b><br>' + unscheduled.map(d => link(d.job)).join(', ') }] : [])) : '';
  // jobs with the very same change (four houses joining developments) share one row
  const sameText = {};
  Object.keys(byJob).sort().forEach(n => {
    const t = byJob[n].lines.slice(0, 4).join('. ') + (byJob[n].lines.length > 4 ? '. And ' + (byJob[n].lines.length - 4) + ' more' : '');
    (sameText[t] = sameText[t] || []).push(n);
  });
  const jobLink = n => link({ name: n, href: byJob[n].href });
  const changedBody = rowsOf(Object.keys(sameText).sort((x, y) => sameText[x][0] < sameText[y][0] ? -1 : 1).map(t => ({ body: sameText[t].map(jobLink).join(', ') + '<br>' + muted(keep(t)) })).concat(lists.length ? [{ body: '<b>Expected listing dates set or moved</b><br>' + lists.map(x => link(x) + ' ' + muted('(' + keep(x.text) + ')')).join(', ') }] : []));
  /* leads: counts per place per day, every-market edition only; a read that failed (rows.unread) says so */
  const leadsBody = market ? '' : (rows.unread || []).includes('leads') ? rowsOf([{ body: muted('The lead counts couldn\'t be read, so they are not in this email.') }]) : (() => {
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
  /* showings: the week's count per listing; a read that failed (rows.unread) says so */
  const unread = rows.unread || [], lost = (part, text) => unread.includes(part) ? rowsOf([{ body: muted(text) }]) : '';   // a part whose read failed says so, never a quiet zero
  const showingsBody = lost('showings', 'This week\'s showings couldn\'t be read, so they are not in this email. The Calendar has them.') || (() => {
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
  const marketingBody = rowsOf((unread.includes('documents') ? [{ body: muted('The pieces we made couldn\'t be read, so the ones out of date are not in this email.') }] : []).concat(Object.keys(made).length ? [{ body: '<b>Made this week</b><br>' + Object.keys(made).sort().map(n => link({ href: made[n].href, name: n }) + (made[n].what ? ' ' + muted('(' + esc(made[n].what) + ')') : '')).join(', ') }] : [])
    .concat(stale.length ? [{ body: '<b>Out of date</b><br>' + stale.map(j => link(j) + ' ' + muted('(' + esc(j.stalePieces.map(p => p.label.toLowerCase()).join(', ')) + ')')).join(', ') }] : []));

  const groups = agenda.map(a => Object.assign({ say: '' }, a, { over: 0 })), sec = (title, html, note) => ({ title, note, html });
  const sections = [groups.length ? { title: 'For Monday', groups } : null, sec('Deal dates', dealsBody, 'next two weeks'), sec('Showings', showingsBody, 'this week'), sec('New developments', devBody, scheduled.concat(unscheduled).filter(d => !d.job.homesListed).length + ' in work'),
    sec(L.EMAIL_HEAD, leadsBody, L.EMAIL_NOTE), sec('What changed this week', changedBody), sec('Marketing', marketingBody), sec('Needs a look', newsletterBody)].filter(x => x && (x.groups || x.html));
  const subject = 'GVC week to ' + W.fmtDay(today) + (market ? ' · ' + MK.name(market) : '') + (preview ? ': ' + preview.split(' · ').slice(0, 2).join(', ') : '');
  const first = agenda.filter(a => a.rows.length && a.rows[0].side).map(a => a.rows[0].name + ' ' + a.rows[0].side).slice(0, 3).join('. ');   // the subject counts; the line under it names
  const drawn = page({ subject, preview: first || preview || some(agenda.length, 'thing', 'things', 'to decide') || 'Nothing to decide this week', title: 'The week to ' + new Date(today + 'T12:00:00').toLocaleDateString('en-US', { day: 'numeric', month: 'long' }), day: where, photos: opts.photos, site: SITE,
    figures: [{ n: s.live, label: 'Active' }, { n: s.contract, label: 'In contract' }, { n: closed.length, label: 'Closed this week' }, { n: errors, label: 'To fix' }],
    sections: sections.length ? sections : [{ title: 'This week', html: rowsOf([{ body: muted('A quiet week: nothing to report.') }]) }],
    foot: 'Sent every Sunday evening. Questions or something wrong? Reply to this email and it reaches Matt.' });
  return { subject, html: drawn.html, images: drawn.images, counts };
}

const MATT = 'matthew@gvcrealestateteam.com';
const sentFile = cfg => require('path').join(cfg.home || '', 'weekly-sent.json');
function lastSent(cfg) { try { return new Date(JSON.parse(require('fs').readFileSync(sentFile(cfg), 'utf8')).at); } catch (e) { return null; } }

// the last second of a New York day, for a preview of a past week
function endOfDay(day) {
  const next = L.addDays(day, 1);
  return ['T04:00:00Z', 'T05:00:00Z'].map(t => new Date(Date.parse(next + t) - 1000)).filter(d => L.nyDay(d) === day).pop();
}

/* unread: the parts whose read failed. The email says so for each, and the Sunday one waits for them first (sendWeekly) */
async function readRows(db, now) {
  const unread = [], soft = (part, p) => p.catch(() => { unread.push(part); return null; });
  const [properties, pitches, devProjects, changes, documents] = await Promise.all([
    db.select('properties'), db.select('pitches'), db.select('dev_projects'),
    db.select('changes', null, '*', { order: 'at.desc', where: ['at=gte.' + new Date(new Date(now).getTime() - 30 * 864e5).toISOString()] }), soft('documents', db.select('documents'))
  ]);
  const leads = await soft('leads', readLeads(db)), showings = await soft('showings', readShowings(db, now));
  return { properties: properties.filter(p => p.stage), pitches, devProjects, changes, documents: documents || [], leads, showings, unread };
}

/* the lead counts, or null when they were never on (the email then says nothing about leads); it throws when they can't be read: the state
   first; nothing more is read before the counts were ever on. Counts per place per day only, never a person */
async function readLeads(db) {
  const got = await db.select('lead_state'), state = L.stateOf(got);
  if (!state) { if (Array.isArray(got) && !got.length) return null; throw new Error('the lead counts\' state could not be read'); }
  if (state.status !== 'on' && !state.everOn) return { state };
  const doors = await db.select('lead_doors', null, 'id,label,dev_project_id,paused,unnamed,last_lead_day,lead_days_ever,usual_gap_days'), places = L.placesOf(doors);
  if (Array.isArray(doors) && !doors.length) return null;   // on, with no places yet
  if (!places) throw new Error('the lead counts\' places could not be read');
  if (!state.readDay) return { state, places, days: [] };
  const to = L.addDays(state.readDay, -1);
  const days = await db.select('lead_days', null, 'door_id,day,n', { limit: 2000, where: ['day=gte.' + L.addDays(to, -6), 'day=lte.' + to] });
  if (!Array.isArray(days)) throw new Error('the lead counts could not be read');
  return { state, places, days };
}

/* the showings of the 15 days ending at `now`, or null with no `now`; it throws when any of it can't be read.
   No title, place or name is asked for, and of the workspace's feedback only which showing it is on */
async function readShowings(db, now) {
  if (!now) return null;
  const last = L.nyDay(now), first = L.addDays(last, -14), CHUNK = 50;
  const events = (await db.select('calendar_events', { kind: 'listing_showing' }, 'event_key,kind,starts_at,ends_at,cancelled,market,property_id,notes_feedback,hidden_at',
    { limit: 500, order: 'starts_at.desc', where: ['starts_at=gte.' + first + 'T00:00:00Z', 'starts_at=lte.' + new Date(now).toISOString()] })).filter(e => !e.hidden_at);   // hidden: 0071
  const typed = await db.select('typed_showings', null, 'id,event_key,property_id,shown_on,separate,created_at',
    { limit: 500, order: 'shown_on.desc', where: ['shown_on=gte.' + first, 'shown_on=lte.' + last] });
  const ids = [...new Set(events.concat(typed).map(e => e.property_id).filter(Boolean))], feedback = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const got = await db.select('showing_feedback', null, 'id,event_key,created_at', { where: ['property_id=in.(' + ids.slice(i, i + CHUNK).join(',') + ')'] });
    got.forEach(f => feedback.push({ event_key: f.event_key, created_at: f.created_at, text: 'said' }));   // a line is never blank (0032), so that it is there is enough
  }
  return { events, typed, feedback };
}

/* what is wrong with the Delray newsletter's sign-ups, or '': counts only, and it never stops the email */
function newsletterLine(home, now) {
  try { return require('./mailerlite/newsletter.js').status(home, now); } catch (e) { return 'Delray newsletter sign-ups: how they are doing couldn\'t be read.'; }
}

const PART_TRIES = 6, MUST_TRIES = 18, LAST_TRY_MS = 15 * 60000;   // ten minutes apart (weekly/wait.js): about an hour for a part, three without the listings

/* every market in one email for now; per-market editions are stage 13. waits: the app's own note of this Sunday's tries ({});
   without one (sent by hand) it goes at once, and says what couldn't be read */
async function sendWeekly(o) {
  const { addresses, SENDER } = require('./mail/gmail.js'), NT = require('./notices.js'), { weeklySlot } = require('./schedule.js');
  const to = [].concat(o.cfg.weeklyTo || MATT), many = addresses(to);
  const now = o.now || new Date(), held = { ok: true, held: true, to, subject: '' };
  const slot = o.waits ? weeklySlot(now) : null, w = o.waits && require('./weekly/wait.js').waiting(o.waits, 'the Sunday email', slot, now);
  if (w) {
    if (!slot) return { ok: false, aborted: 'Too late for this Sunday\'s email' };   // jobs run one after another, so this one can start long after it was due
    if ((lastSent(o.cfg) || 0) >= slot) { w.over(); return { ok: true, skipped: 'Already sent this Sunday.' }; }   // by hand, while this one waited
    if (w.resting()) return held;
  }
  // to Matt alone it always goes; with anybody else on it, it is counted like the rest and may have to wait (notices.js)
  const alone = many.every(a => a === SENDER), last = w && !weeklySlot(new Date(+now + LAST_TRY_MS));
  if (!alone && await NT.holding(o.client)) return held;
  const again = (what, most) => w && w.failed(what) < most && !last;
  let rows;
  try { rows = await readRows(o.client, now); } catch (e) { if (again('the listings', MUST_TRIES)) return held; if (w) w.over(); throw e; }
  if (rows.unread.length && again(rows.unread.join(', '), PART_TRIES)) return held;
  const got = alone ? {} : await NT.chunk(o.client, 'the Sunday email', { emails: many.length }, true);
  if (got.away && w && !again('the count of emails', MUST_TRIES)) { w.over(); throw new Error('The count of emails could not be reached, so the Sunday email didn\'t go'); }
  if (got.held) return held;
  if (w) w.over();
  rows.newsletter = newsletterLine(o.cfg.home, now);
  const photos = await PH.load(rows.properties, { driveRoot: DRIVE });
  const r = build(rows, { now, today: o.today || W.today(), nyToday: o.nyToday || L.nyDay(new Date()), photos });
  // written down before it goes, so one with no answer is never sent again by a restart that evening
  const fs = require('fs'), f = sentFile(o.cfg), was = fs.existsSync(f) ? fs.readFileSync(f) : null;
  fs.writeFileSync(f, JSON.stringify({ at: now.toISOString(), to, subject: r.subject }));
  let id;
  try { id = await o.mail.send({ to, subject: r.subject, html: r.html, images: r.images, tells: got.tells }); }
  catch (e) { if (e.notSent) { if (was) fs.writeFileSync(f, was); else fs.unlinkSync(f); } throw e; }   // it certainly didn't go: a restart may try it again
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
    if (s.held) { console.log('Not sent: the count of emails couldn\'t be reached, or automatic emails and changes are stopped at 50 people in an hour. Matt starts them again on the Errors page.'); return; }
    console.log('Sent "' + s.subject + '" to ' + s.to.join(', '));
    return;
  }
  if (!argv.includes('--preview')) { console.log('Use --preview (writes a file) or --send (emails it now).'); return; }
  const arg = k => { const i = argv.indexOf(k); return i !== -1 ? argv[i + 1] : null; };
  const market = arg('--market'), today = arg('--date') || W.today();
  if (market && !MK.get(market)) { console.log('Unknown market ' + market + ': use ' + MK.CODES.join(', ')); return; }
  const now = arg('--date') ? endOfDay(today) : new Date();
  const rows = await readRows(db, now), r = build(rows, { now, today, market, nyToday: L.nyDay(new Date()), photos: await PH.load(rows.properties, { driveRoot: DRIVE }) });
  const out = path.join(__dirname, '..', 'exports', 'weekly-report-' + today + (market ? '-' + market : '') + '.html');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, PH.inline(r.html, r.images));
  console.log(r.subject + '\n' + JSON.stringify(r.counts) + '\nWritten: ' + out);
}

if (require.main === module) main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exit(1); });
module.exports = { build, sendWeekly, lastSent, readRows, endOfDay };
